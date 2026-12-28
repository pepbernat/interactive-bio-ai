class AIEngine {
    constructor() { }

    async processMessage(message, sessionId) {
        try {
            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message, sessionId })
            });

            if (!res.ok) {
                const text = await res.text();
                console.error('Error desde /api/chat:', res.status, text);
                // 400 (mensaje no válido) y 429 (límite de peticiones o de conversación) traen
                // una explicación pensada para el visitante: se muestra en lugar del error genérico.
                if (res.status === 400 || res.status === 429) {
                    let serverMessage = '';
                    try { serverMessage = JSON.parse(text).error; } catch (e) { /* cuerpo no JSON */ }
                    if (typeof serverMessage === 'string' && serverMessage) return serverMessage;
                }
                throw new Error('Error desde el servidor de IA');
            }

            const data = await res.json();
            // Actualizar sessionId si el servidor devuelve uno nuevo
            if (data.sessionId) {
                chatState.sessionId = data.sessionId;
            }
            return data.reply || "Lo siento, no he podido generar una respuesta en este momento.";
        } catch (error) {
            console.error('Error al llamar al backend:', error);
            return "Lo siento, ocurrió un error al contactar al servicio de IA.";
        }
    }
}