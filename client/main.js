// Debe coincidir con el primer mensaje que ya viene escrito en index.html
const WELCOME_MESSAGE = '¡Hola! Soy Pep en versión asistente. Pregúntame por mi trayectoria, por cómo trabajo o por cómo contactar conmigo.';
const MAX_CHARS = 200;
const SHOW_COUNT_FROM = 160;

// Utilidades de formato seguro para mensajes con saltos de línea, negritas y enlaces
function escapeHTML(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatMessageContent(content = '') {
    const escaped = escapeHTML(content);
    // Markdown simple: **negrita**
    const bolded = escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    // Markdown links: [texto](url)
    const linked = bolded.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    // Saltos de línea
    return linked.replace(/\n/g, '<br>');
}

// Estado del chat. ai-engine.js escribe chatState.sessionId con el id que devuelve el servidor.
const chatState = {
    messages: [{ content: WELCOME_MESSAGE, sender: 'assistant', timestamp: new Date() }],
    isProcessing: false,
    aiEngine: null,
    sessionId: null
};

const elements = {
    chatCard: document.getElementById('chatCard'),
    chatForm: document.getElementById('chatForm'),
    chatMessages: document.getElementById('chatMessages'),
    chatInput: document.getElementById('chatInput'),
    sendButton: document.getElementById('sendButton'),
    charCount: document.getElementById('charCount'),
    clearHistory: document.getElementById('clearHistory'),
    chips: document.querySelectorAll('.chip'),
    siteNav: document.getElementById('siteNav'),
    askBar: document.getElementById('askBar')
};

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

class ChatSystem {
    constructor() {
        chatState.aiEngine = new AIEngine();
        this.bindEvents();
        this.updateCharCount();
    }

    bindEvents() {
        elements.chatForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const message = elements.chatInput.value.trim();
            if (!message || chatState.isProcessing) return;
            elements.chatInput.value = '';
            this.updateCharCount();
            this.autoResizeInput();
            this.ask(message);
        });

        // Enter envía; Shift+Enter añade una línea
        elements.chatInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                elements.chatForm.requestSubmit();
            }
        });

        elements.chatInput.addEventListener('input', () => {
            this.updateCharCount();
            this.autoResizeInput();
        });

        elements.chips.forEach((chip) => {
            chip.addEventListener('click', () => this.ask(chip.dataset.question));
        });

        elements.clearHistory.addEventListener('click', () => this.resetConversation());
    }

    async ask(message) {
        if (!message || chatState.isProcessing) return;

        const question = this.addMessage(message, 'user');
        this.setBusy(true);
        const typing = this.showTyping();

        let response;
        try {
            response = await chatState.aiEngine.processMessage(message, chatState.sessionId);
        } catch (error) {
            console.error('Error processing message:', error);
            response = 'Hubo un error procesando tu mensaje. Por favor, intenta de nuevo.';
        }

        typing.remove();
        this.addMessage(response, 'assistant');
        // Deja a la vista la pregunta y el principio de la respuesta, no su final
        this.scrollMessagesTo(question.offsetTop - 12);
        this.setBusy(false);
    }

    addMessage(content, sender) {
        const message = document.createElement('div');
        message.className = `msg msg--${sender}`;
        message.innerHTML = formatMessageContent(content);
        elements.chatMessages.appendChild(message);
        this.scrollMessagesTo(elements.chatMessages.scrollHeight);
        chatState.messages.push({ content, sender, timestamp: new Date() });
        return message;
    }

    showTyping() {
        const typing = document.createElement('div');
        typing.className = 'msg msg--assistant msg--typing';
        typing.setAttribute('aria-hidden', 'true');
        typing.innerHTML = '<span></span><span></span><span></span>';
        elements.chatMessages.appendChild(typing);
        this.scrollMessagesTo(elements.chatMessages.scrollHeight);
        return typing;
    }

    setBusy(busy) {
        chatState.isProcessing = busy;
        elements.sendButton.disabled = busy;
        elements.clearHistory.disabled = busy;
        elements.chips.forEach((chip) => { chip.disabled = busy; });
        elements.chatMessages.setAttribute('aria-busy', String(busy));
    }

    resetConversation() {
        if (chatState.isProcessing) return;
        elements.chatMessages.innerHTML = '';
        chatState.messages = [];
        // Nueva sesión en el servidor: sin esto el modelo seguiría recordando la conversación borrada
        chatState.sessionId = null;
        this.addMessage(WELCOME_MESSAGE, 'assistant');
        elements.chatInput.value = '';
        this.updateCharCount();
        this.autoResizeInput();
    }

    scrollMessagesTo(top) {
        elements.chatMessages.scrollTo({ top, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
    }

    updateCharCount() {
        const length = elements.chatInput.value.length;
        elements.charCount.textContent = length >= SHOW_COUNT_FROM ? `${length}/${MAX_CHARS}` : '';
        elements.charCount.classList.toggle('is-near-limit', length >= SHOW_COUNT_FROM);
    }

    autoResizeInput() {
        elements.chatInput.style.height = 'auto';
        elements.chatInput.style.height = `${Math.min(elements.chatInput.scrollHeight, 132)}px`;
    }
}

// Navegación: estado de la barra, sección activa y acceso al chat desde cualquier punto
function initNavigation() {
    document.querySelectorAll('[data-open-chat]').forEach((trigger) => {
        trigger.addEventListener('click', (e) => {
            e.preventDefault();
            elements.chatCard.scrollIntoView({ behavior: reducedMotion.matches ? 'auto' : 'smooth', block: 'start' });
            elements.chatInput.focus({ preventScroll: true });
        });
    });

    if (!('IntersectionObserver' in window)) return;

    const navHeight = elements.siteNav.offsetHeight;

    // La barra cambia de estado cuando la cabecera queda por encima
    const hero = document.getElementById('inicio');
    new IntersectionObserver(([entry]) => {
        elements.siteNav.classList.toggle('is-scrolled', !entry.isIntersecting);
    }, { rootMargin: `-${navHeight}px 0px 0px 0px` }).observe(hero);

    // La barra inferior aparece cuando el chat sale de la vista
    new IntersectionObserver(([entry]) => {
        elements.askBar.classList.toggle('is-visible', !entry.isIntersecting);
    }).observe(elements.chatCard);

    // Sección activa: la que cruza una línea situada un poco por encima del centro
    const links = new Map();
    elements.siteNav.querySelectorAll('.nav-links a').forEach((link) => {
        links.set(link.getAttribute('href').slice(1), link);
    });
    const spy = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            const link = links.get(entry.target.id);
            if (!link) return;
            link.classList.toggle('is-active', entry.isIntersecting);
            if (entry.isIntersecting) {
                link.setAttribute('aria-current', 'location');
            } else {
                link.removeAttribute('aria-current');
            }
        });
    }, { rootMargin: '-40% 0px -55% 0px' });
    links.forEach((_, id) => {
        const section = document.getElementById(id);
        if (section) spy.observe(section);
    });
}

new ChatSystem();
initNavigation();
