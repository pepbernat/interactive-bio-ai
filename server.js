require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cors = require('cors');
const compression = require('compression');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const db = require('./src/db');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const { generateKnowledgeEmbeddings, buildContextualSystemPrompt, buildFullSystemPrompt } = require('./src/embeddings');

// Umbral: ~100k chars ≈ 25k tokens, seguro para cualquier modelo moderno (128k context).
// Por debajo → contexto completo (más fiable). Por encima → RAG con embeddings.
const EMBEDDINGS_THRESHOLD_CHARS = 100_000;
let USE_EMBEDDINGS = false; // se decide en initServer() tras leer el fichero

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-5.4-nano';

function intFromEnv(name, fallback) {
    const value = parseInt(process.env[name], 10);
    return Number.isFinite(value) && value > 0 ? value : fallback;
}

// Límites del chat público (protegen el coste de la API de OpenAI)
const MAX_MESSAGE_CHARS = intFromEnv('MAX_MESSAGE_CHARS', 1000);
const MAX_HISTORY_MESSAGES = intFromEnv('MAX_HISTORY_MESSAGES', 20); // mensajes previos enviados al modelo
const MAX_SESSION_MESSAGES = intFromEnv('MAX_SESSION_MESSAGES', 200); // mensajes guardados por sesión
const CHAT_RATE_LIMIT_PER_MINUTE = intFromEnv('CHAT_RATE_LIMIT_PER_MINUTE', 30);

// El secreto JWT nunca debe tener un valor conocido. Si no está configurado se genera
// uno aleatorio en cada arranque: seguro, pero las sesiones del dashboard caducan al reiniciar.
const KNOWN_INSECURE_SECRETS = new Set(['dev_secret_key_change_in_prod', 'your_secret']);
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || KNOWN_INSECURE_SECRETS.has(JWT_SECRET)) {
    JWT_SECRET = crypto.randomBytes(48).toString('hex');
    console.warn('⚠ JWT_SECRET no configurado (o con un valor de ejemplo). Se usa un secreto aleatorio temporal: las sesiones del dashboard se cerrarán en cada reinicio. Define JWT_SECRET en el entorno.');
}
const JWT_OPTIONS = { algorithms: ['HS256'] };
const TOKEN_TTL_HOURS = 12;

// Cookie de sesión: Secure en producción (se puede forzar con COOKIE_SECURE=true|false)
const COOKIE_SECURE = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === 'true'
    : IS_PRODUCTION;
const COOKIE_BASE_OPTIONS = { httpOnly: true, sameSite: 'strict', secure: COOKIE_SECURE, path: '/' };
const COOKIE_OPTIONS = { ...COOKIE_BASE_OPTIONS, maxAge: TOKEN_TTL_HOURS * 60 * 60 * 1000 };

const app = express();

// Detrás de un proxy inverso (nginx, Traefik, Cloudflare...) define TRUST_PROXY (p. ej. "1")
// para que el límite de peticiones se aplique por IP real del visitante.
if (process.env.TRUST_PROXY) {
    const raw = process.env.TRUST_PROXY;
    app.set('trust proxy', /^\d+$/.test(raw) ? parseInt(raw, 10) : (raw === 'true' ? true : raw));
}

app.use(compression()); // Enable Gzip/Brotli compression
app.use(helmet({
    contentSecurityPolicy: false, // Pendiente: requiere sacar los scripts/estilos inline de index.html y dashboard.html
    crossOriginEmbedderPolicy: false
}));

// El frontend se sirve desde el mismo origen, así que CORS queda cerrado por defecto.
// Para permitir otros orígenes: CORS_ORIGIN=https://uno.com,https://dos.com
if (process.env.CORS_ORIGIN) {
    const origins = process.env.CORS_ORIGIN.split(',').map(o => o.trim()).filter(Boolean);
    app.use(cors({ origin: origins }));
}

app.use(express.json({ limit: '20kb' }));
app.use(cookieParser());

// Envuelve handlers async para que cualquier excepción llegue al middleware de errores
// en lugar de tumbar el proceso (Express 4 no captura promesas rechazadas).
const asyncHandler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const chatLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: CHAT_RATE_LIMIT_PER_MINUTE,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiadas peticiones. Espera un momento y vuelve a intentarlo.' }
});

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiados intentos. Vuelve a probar en unos minutos.' }
});

const knowledgePath = path.join(__dirname, 'knowledge.md');
let knowledgeText = '';
try {
    if (fs.existsSync(knowledgePath)) {
        knowledgeText = fs.readFileSync(knowledgePath, 'utf8');
    } else {
        console.warn('knowledge.md no encontrado. El sistema funcionará con capacidad reducida.');
    }
} catch (err) {
    console.warn('No se pudo cargar knowledge.md en el servidor:', err.message);
}

// Helper para extraer info básica del perfil desde Markdown (para fallback)
function extractProfileBasic(markdownText) {
    if (!markdownText) return { name: 'Asistente', title: '' };
    const nameMatch = markdownText.match(/^# Perfil:\s*(.*)/m);
    const headlineMatch = markdownText.match(/- Headline:\s*(.*)/m);
    return {
        name: nameMatch ? nameMatch[1].trim() : 'Asistente',
        title: headlineMatch ? headlineMatch[1].trim() : ''
    };
}

function serializeMessagesForModel(messages = []) {
    return messages
        .filter(msg => msg && typeof msg.content === 'string' && msg.content.length > 0)
        .map(msg => ({ role: msg.role, content: msg.content }));
}

const SESSION_ID_REGEX = /^[A-Za-z0-9_-]{8,100}$/;

function resolveSessionId(candidate) {
    if (typeof candidate === 'string' && SESSION_ID_REGEX.test(candidate)) return candidate;
    return `session_${crypto.randomUUID()}`;
}

// Determinar ruta de estáticos (public o client)
const publicPath = path.join(__dirname, 'public');
const clientPath = path.join(__dirname, 'client');
const usePublic = fs.existsSync(publicPath);
const staticPath = usePublic ? publicPath : clientPath;
console.log(`✓ Sirviendo estáticos desde: ${usePublic ? 'public (Build)' : 'client (Dev)'}`);

const NO_CACHE_HTML = 'no-cache, no-store, must-revalidate';

app.get('/', (req, res) => {
    res.setHeader('Cache-Control', NO_CACHE_HTML);
    res.sendFile(path.join(staticPath, 'index.html'));
});

app.post('/api/chat', chatLimiter, asyncHandler(async (req, res) => {
    const { message: rawMessage, sessionId } = req.body || {};
    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';
    if (!message) {
        return res.status(400).json({ error: 'Se requiere campo `message` en el body.' });
    }
    if (message.length > MAX_MESSAGE_CHARS) {
        return res.status(400).json({ error: `El mensaje supera el máximo de ${MAX_MESSAGE_CHARS} caracteres.` });
    }

    if (!OPENAI_API_KEY) {
        return res.status(503).json({ error: 'OPENAI_API_KEY no configurada en el servidor.' });
    }

    const sid = resolveSessionId(sessionId);

    // Recuperar historial desde SQLite
    const fullHistory = await db.getMessages(sid);
    if (fullHistory.length >= MAX_SESSION_MESSAGES) {
        return res.status(429).json({ error: 'Esta conversación ha alcanzado su límite. Limpia el chat para empezar una nueva.' });
    }
    const history = fullHistory.slice(-MAX_HISTORY_MESSAGES);

    let systemPrompt;
    try {
        if (!knowledgeText) throw new Error('Knowledge base vacía');
        systemPrompt = USE_EMBEDDINGS
            ? await buildContextualSystemPrompt(knowledgeText, message)
            : buildFullSystemPrompt(knowledgeText);
    } catch (err) {
        console.warn('Error construyendo system prompt, usando prompt estándar:', err.message);
        // Fallback al prompt estándar
        const profile = extractProfileBasic(knowledgeText);
        const profileName = profile.name;
        const profileTitle = profile.title;
        systemPrompt = `Eres un asistente conversacional en español.
INSTRUCCIONES:
- Informa que hay un problema temporal para acceder al perfil de ${profileName}${profileTitle ? `, ${profileTitle}` : ''}.
- Responde con cortesía y concisión.
- Usa Markdown simple: negritas para ideas clave, listas breves y enlaces cuando aplique.
- Si no puedes responder, ofrece este enlace para contacto directo: https://www.linkedin.com/in/pepbernat4/ y sugiere que deje su forma de contactar para que le escribas.
- Cierra cada respuesta pidiendo su nombre y un medio de contacto (email o LinkedIn) o, si no quiere aún, invitando a que lance otra pregunta concreta.
- Si ya compartió sus datos de contacto, no los vuelvas a pedir; céntrate en resolver su duda o en la siguiente pregunta que deba responderte.
- No inventes datos.`;
    }

    // Construir messages incluyendo historial (history son {role, content, timestamp})
    const messages = [
        { role: 'system', content: systemPrompt },
        ...serializeMessagesForModel(history),
        { role: 'user', content: message }
    ];

    const payload = {
        model: OPENAI_MODEL,
        messages: messages,
        max_completion_tokens: parseInt(process.env.MAX_TOKENS || '2000', 10),
        temperature: parseFloat(process.env.TEMPERATURE || '0')
    };

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${OPENAI_API_KEY}`
        },
        body: JSON.stringify(payload)
    });

    if (!response.ok) {
        // El detalle se queda en el log del servidor; no se expone al visitante.
        const detail = await response.text();
        console.error('OpenAI API error:', response.status, detail);
        return res.status(502).json({ error: 'Error desde la API de OpenAI' });
    }

    const data = await response.json();
    const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    const reply = typeof content === 'string' ? content.trim() : '';

    if (!reply) {
        console.error('OpenAI devolvió una respuesta vacía. finish_reason:', data.choices && data.choices[0] && data.choices[0].finish_reason);
        return res.status(502).json({ error: 'El modelo no devolvió respuesta. Inténtalo de nuevo.' });
    }

    // Guardar mensajes en SQLite
    await db.addMessage(sid, 'user', message);
    await db.addMessage(sid, 'assistant', reply);

    return res.json({ reply, sessionId: sid });
}));


// --- AUTENTICACIÓN Y SEGURIDAD ---

function verifyToken(token) {
    if (!token || typeof token !== 'string') return null;
    try {
        return jwt.verify(token, JWT_SECRET, JWT_OPTIONS);
    } catch (err) {
        return null;
    }
}

function issueSessionCookie(res, user) {
    const token = jwt.sign({ username: user.username, role: user.role }, JWT_SECRET, { expiresIn: `${TOKEN_TTL_HOURS}h` });
    res.cookie('token', token, COOKIE_OPTIONS);
}

const USERNAME_REGEX = /^[A-Za-z0-9._-]{3,50}$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 72; // bcrypt ignora lo que pase de 72 bytes
const VALID_ROLES = ['admin', 'readonly'];

function validateCredentials(username, password) {
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
        return 'Faltan datos';
    }
    if (!USERNAME_REGEX.test(username)) {
        return 'Usuario no válido: usa de 3 a 50 letras, números, punto, guion o guion bajo.';
    }
    if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
        return `La contraseña debe tener entre ${MIN_PASSWORD_LENGTH} y ${MAX_PASSWORD_LENGTH} caracteres.`;
    }
    return null;
}

const requireAuth = (req, res, next) => {
    const decoded = verifyToken(req.cookies.token);
    if (!decoded) return res.status(401).json({ error: 'No autorizado' });
    req.user = decoded;
    next();
};

const requireAdmin = (req, res, next) => {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Acceso denegado: Requiere Admin' });
    }
    next();
};

app.get('/api/auth/status', asyncHandler(async (req, res) => {
    const hasUsers = await db.hasUsers();
    const user = verifyToken(req.cookies.token);

    res.json({
        setupNeeded: !hasUsers,
        isLoggedIn: !!user,
        user: user ? { username: user.username, role: user.role } : null
    });
}));

// Registro público: solo para crear el primer usuario (admin). Después, los usuarios
// se crean desde el dashboard con POST /api/users (requiere admin).
app.post('/api/auth/register', authLimiter, asyncHandler(async (req, res) => {
    const { username, password } = req.body || {};

    if (await db.hasUsers()) {
        return res.status(403).json({ error: 'El registro público está cerrado.' });
    }

    const validationError = validateCredentials(username, password);
    if (validationError) return res.status(400).json({ error: validationError });

    const hash = await bcrypt.hash(password, 10);
    // db.createUser hace admin al primer usuario
    const newUser = await db.createUser(username, hash);
    issueSessionCookie(res, newUser);
    res.json({ success: true, user: newUser });
}));

app.post('/api/auth/login', authLimiter, asyncHandler(async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
        return res.status(400).json({ error: 'Faltan datos' });
    }

    const user = await db.getUser(username);
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        return res.status(401).json({ error: 'Credenciales incorrectas' });
    }

    issueSessionCookie(res, user);
    res.json({ success: true, user: { username: user.username, role: user.role } });
}));

app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('token', COOKIE_BASE_OPTIONS);
    res.json({ success: true });
});

// --- API USER MANAGEMENT (ADMIN) ---

app.get('/api/users', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const users = await db.listUsers();
    res.json({ users });
}));

app.post('/api/users', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    const { username, password, role } = req.body || {};

    const validationError = validateCredentials(username, password);
    if (validationError) return res.status(400).json({ error: validationError });

    const finalRole = role || 'readonly';
    if (!VALID_ROLES.includes(finalRole)) return res.status(400).json({ error: 'Rol no válido' });

    try {
        const hash = await bcrypt.hash(password, 10);
        await db.createUser(username, hash, finalRole);
        res.json({ success: true });
    } catch (err) {
        if (err && err.message && err.message.includes('UNIQUE')) {
            return res.status(409).json({ error: 'Usuario ya existe' });
        }
        throw err;
    }
}));

app.delete('/api/users/:username', requireAuth, requireAdmin, asyncHandler(async (req, res) => {
    if (req.params.username === req.user.username) return res.status(400).json({ error: 'No puedes borrarte a ti mismo' });
    await db.deleteUser(req.params.username);
    res.json({ success: true });
}));

// --- DASHBOARD API (PROTECTED) ---

app.get('/api/dashboard/sessions', requireAuth, asyncHandler(async (req, res) => {
    const sessions = await db.getAllSessionsWithMessages();
    const summary = sessions.map(s => ({
        sessionId: s.sessionId,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        messageCount: s.messages.length,
        preview: s.messages.length > 0 ? String(s.messages[0].content || '').substring(0, 100) : '(Empty)'
    }));
    res.json({ sessions: summary });
}));

app.get('/api/dashboard/sessions/:id', requireAuth, asyncHandler(async (req, res) => {
    const session = await db.getSession(req.params.id);
    if (!session) return res.status(404).json({ error: 'Sesión no encontrada' });
    const messages = await db.getMessages(req.params.id);
    res.json({ session: { ...session, messages } });
}));

// Serve Dashboard HTML
app.get('/dashboard', (req, res) => {
    res.setHeader('Cache-Control', NO_CACHE_HTML);
    res.sendFile(path.join(staticPath, 'dashboard.html'));
});

app.use(express.static(staticPath, {
    etag: true,
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
            // No cachear HTML para asegurar que siempre se carguen las últimas referencias
            res.setHeader('Cache-Control', NO_CACHE_HTML);
        } else if (filePath.match(/\.[0-9a-f]{8}\.(js|css)$/)) {
            // Archivos con hash: cachear por 1 año (immutable)
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
            // Otros estáticos: cachear por 1 día
            res.setHeader('Cache-Control', 'public, max-age=86400');
        }
    }
}));

// Rutas de API inexistentes → JSON, no HTML
app.use('/api', (req, res) => {
    res.status(404).json({ error: 'No encontrado' });
});

// Middleware de errores: ninguna excepción debe tumbar el proceso ni filtrar detalles.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err && (err.status || err.statusCode);
    if (status === 413) return res.status(413).json({ error: 'Petición demasiado grande' });
    if (status && status >= 400 && status < 500) return res.status(status).json({ error: 'Petición no válida' });
    console.error('Error no controlado:', err);
    res.status(500).json({ error: 'Error interno del servidor' });
});

// Inicializar embeddings y servidor
async function initServer() {
    try {
        // Inicializar DB
        await db.initDB();

        if (knowledgeText && knowledgeText.length > 0) {
            USE_EMBEDDINGS = knowledgeText.length > EMBEDDINGS_THRESHOLD_CHARS;
            if (USE_EMBEDDINGS) {
                console.log(`knowledge.md: ${knowledgeText.length} chars — supera el umbral (${EMBEDDINGS_THRESHOLD_CHARS}), activando embeddings semánticos...`);
                await generateKnowledgeEmbeddings(knowledgeText);
                console.log('✓ Servidor listo con búsqueda semántica activada');
            } else {
                console.log(`knowledge.md: ${knowledgeText.length} chars — bajo el umbral (${EMBEDDINGS_THRESHOLD_CHARS}), usando contexto completo`);
            }
        } else {
            console.warn('⚠ knowledge.md vacío o no encontrado');
        }
    } catch (err) {
        console.error('Error al inicializar servidor:', err.message);
        // Continuar de todas formas
    }

    if (!OPENAI_API_KEY) {
        console.warn('⚠ OPENAI_API_KEY no configurada: el chat responderá 503 hasta que se defina.');
    }

    app.listen(PORT, HOST, () => console.log(`✓ Servidor iniciado en http://${HOST}:${PORT}`));
}

initServer();
