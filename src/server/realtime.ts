import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface ActiveCollaborator {
  uid: string;
  userId?: number;
  displayName: string;
  email: string;
  avatarUrl?: string;
  workspaceId: number;
  activeTab: string;
  datasetId?: number | null;
  connectedAt: string;
}

interface ClientSocket extends WebSocket {
  clientInfo?: ActiveCollaborator;
  isAlive?: boolean;
}

class RealtimeHub {
  private wss: WebSocketServer | null = null;

  attach(server: HttpServer) {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', async (ws: ClientSocket, req) => {
      try {
        const url = new URL(req.url || '/ws', 'http://localhost');
        const token = url.searchParams.get('token');
        const workspaceId = Number(url.searchParams.get('workspaceId') || 1);
        const displayNameParam = url.searchParams.get('name');

        if (!token) {
          ws.close(4001, 'Missing auth token');
          return;
        }

        const decoded = await adminAuth.verifyIdToken(token);
        ws.isAlive = true;
        ws.clientInfo = {
          uid: decoded.uid,
          displayName: displayNameParam || decoded.name || decoded.email?.split('@')[0] || 'Collaborator',
          email: decoded.email || '',
          avatarUrl: decoded.picture || undefined,
          workspaceId,
          activeTab: 'overview',
          datasetId: null,
          connectedAt: new Date().toISOString(),
        };

        this.broadcastPresence(workspaceId);

        ws.on('pong', () => {
          ws.isAlive = true;
        });

        ws.on('message', (raw) => {
          try {
            const msg = JSON.parse(raw.toString());
            if (msg.type === 'presence:update' && ws.clientInfo) {
              const prevWs = ws.clientInfo.workspaceId;
              ws.clientInfo.activeTab = String(msg.activeTab || 'overview');
              ws.clientInfo.datasetId = msg.datasetId ? Number(msg.datasetId) : null;
              if (msg.workspaceId) {
                ws.clientInfo.workspaceId = Number(msg.workspaceId);
              }
              this.broadcastPresence(ws.clientInfo.workspaceId);
              if (prevWs !== ws.clientInfo.workspaceId) {
                this.broadcastPresence(prevWs);
              }
            }
          } catch {
            // ignore malformed frame
          }
        });

        ws.on('close', () => {
          if (ws.clientInfo) {
            this.broadcastPresence(ws.clientInfo.workspaceId);
          }
        });
      } catch {
        ws.close(4002, 'Invalid auth token');
      }
    });

    const interval = setInterval(() => {
      if (!this.wss) return;
      this.wss.clients.forEach((client) => {
        const cs = client as ClientSocket;
        if (cs.isAlive === false) {
          cs.terminate();
          return;
        }
        cs.isAlive = false;
        cs.ping();
      });
    }, 30000);

    this.wss.on('close', () => clearInterval(interval));
  }

  getActiveCollaborators(workspaceId: number): ActiveCollaborator[] {
    if (!this.wss) return [];
    const seen = new Map<string, ActiveCollaborator>();
    this.wss.clients.forEach((client) => {
      const cs = client as ClientSocket;
      if (cs.readyState === WebSocket.OPEN && cs.clientInfo && cs.clientInfo.workspaceId === workspaceId) {
        seen.set(cs.clientInfo.uid, cs.clientInfo);
      }
    });
    return Array.from(seen.values());
  }

  broadcastPresence(workspaceId: number) {
    const collaborators = this.getActiveCollaborators(workspaceId);
    this.broadcastToWorkspace(workspaceId, 'presence:update', { collaborators });
  }

  broadcastToWorkspace(workspaceId: number, event: string, payload: unknown) {
    if (!this.wss) return;
    const message = JSON.stringify({ event, payload, timestamp: new Date().toISOString() });
    this.wss.clients.forEach((client) => {
      const cs = client as ClientSocket;
      if (cs.readyState === WebSocket.OPEN && cs.clientInfo?.workspaceId === workspaceId) {
        cs.send(message);
      }
    });
  }
}

export const realtimeHub = new RealtimeHub();
