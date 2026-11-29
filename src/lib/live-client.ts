export interface ClientLiveSession {
  sendRealtimeInput: (data: {
    audio?: { mimeType: string; data: string };
    video?: { mimeType: string; data: string };
    text?: string;
    audioStreamEnd?: boolean;
    activityStart?: Record<string, never>;
    activityEnd?: Record<string, never>;
  }) => void;
  sendClientContent: (content: {
    turns: any[];
    turnComplete?: boolean;
  }) => void;
  sendToolResponse: (response: {
    functionResponses: any[];
  }) => void;
  close: () => void;
}

export interface LiveClientCallbacks {
  onopen?: () => void;
  onclose?: () => void;
  onerror?: (err: any) => void;
  onmessage?: (message: any) => void;
}

export interface ConnectLiveSessionOptions {
  model: string;
  config: any;
  callbacks: LiveClientCallbacks;
}

export function connectLiveSession(options: ConnectLiveSessionOptions): Promise<ClientLiveSession> {
  return new Promise((resolve, reject) => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/api/live-ws`;
    const ws = new WebSocket(wsUrl);

    let hasOpened = false;

    const session: ClientLiveSession = {
      sendRealtimeInput: (data) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'realtime_input', data }));
        }
      },
      sendClientContent: (content) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'client_content',
            turns: content.turns,
            turnComplete: content.turnComplete
          }));
        }
      },
      sendToolResponse: (response) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'tool_response',
            functionResponses: response.functionResponses
          }));
        }
      },
      close: () => {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'close' }));
          }
          ws.close();
        } catch (e) {
          // Ignore close errors
        }
      }
    };

    ws.onopen = () => {
      // Send initial setup parameters to the server
      ws.send(JSON.stringify({
        type: 'setup',
        model: options.model,
        config: options.config
      }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'open') {
          if (!hasOpened) {
            hasOpened = true;
            resolve(session);
            options.callbacks.onopen?.();
          }
        } else if (msg.type === 'server_content') {
          options.callbacks.onmessage?.(msg.serverMessage);
        } else if (msg.type === 'error') {
          const err = new Error(msg.error || 'Live API session error');
          if (!hasOpened) {
            reject(err);
          }
          options.callbacks.onerror?.(err);
        } else if (msg.type === 'close') {
          options.callbacks.onclose?.();
        }
      } catch (err) {
        console.error('Error handling server message:', err);
      }
    };

    ws.onerror = (err) => {
      if (!hasOpened) {
        reject(err);
      }
      options.callbacks.onerror?.(err);
    };

    ws.onclose = () => {
      options.callbacks.onclose?.();
    };
  });
}
