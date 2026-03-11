const jwt = require('jsonwebtoken');
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-kaios-key';

// Keep track of connected clients
// For scaled MVP, we'd use Redis Pub/Sub, but simple Map works for single-server MVP.
const connectedClients = new Map(); // userId -> WebSocket

function setupSocketHandler(wss) {
  wss.on('connection', (ws) => {
    let authenticatedUserId = null;

    ws.on('message', async (message) => {
      let data;
      try {
        data = JSON.parse(message);
      } catch (err) {
        return ws.send(JSON.stringify({ type: 'ws:error', code: 'PARSE_ERROR', message: 'Invalid JSON' }));
      }

      const { type, payload } = data;

      // 1. Authentication
      if (type === 'ws:authenticate') {
        const { token } = payload;
        try {
          const decoded = jwt.verify(token, JWT_SECRET);
          authenticatedUserId = decoded.userId;
          connectedClients.set(authenticatedUserId, ws);
          
          ws.send(JSON.stringify({
            type: 'ws:authenticated',
            payload: { userId: authenticatedUserId, serverTime: Date.now() }
          }));
          
          // Optional: Flush offline message queue here
        } catch (err) {
          ws.send(JSON.stringify({ type: 'ws:error', code: 'AUTH_FAILED', message: 'Invalid token' }));
          ws.close(4000, 'Unauthorized');
        }
        return;
      }

      // Check if authenticated for subsequent events
      if (!authenticatedUserId) {
        return ws.send(JSON.stringify({ type: 'ws:error', code: 'UNAUTHORIZED', message: 'Authenticate first' }));
      }

      // 2. Messaging Routing
      if (type === 'ws:message:send') {
        const { to, content, localId, msgType = 'text' } = payload;
        const messageId = `msg_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
        const timestamp = Date.now();

        // Send ACK back to sender
        ws.send(JSON.stringify({
          type: 'ws:message:sent',
          payload: { localId, messageId, timestamp }
        }));

        if (to && to.startsWith('grp_')) {
          // Group Fanout
          try {
            const { rows } = await db.query('SELECT user_id FROM participants WHERE conversation_id = $1 AND user_id != $2', [to, authenticatedUserId]);
            for (const row of rows) {
              const recipientWs = connectedClients.get(row.user_id);
              if (recipientWs && recipientWs.readyState === 1) {
                recipientWs.send(JSON.stringify({
                  type: 'ws:message:new',
                  payload: {
                    from: to,
                    sender_id: authenticatedUserId,
                    messageId,
                    type: msgType,
                    content,
                    timestamp
                  }
                }));
              }
            }
          } catch (e) {
            console.error('Group fanout error', e);
          }
        } else {
          // Direct message
          try {
             const checkBlock = await db.query('SELECT 1 FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2', [to, authenticatedUserId]);
             if (checkBlock.rowCount > 0) {
               return ws.send(JSON.stringify({ type: 'ws:error', message: 'User blocked' }));
             }
             
             const recipientWs = connectedClients.get(to);
             if (recipientWs && recipientWs.readyState === 1) { // 1 = OPEN
               recipientWs.send(JSON.stringify({
                 type: 'ws:message:new',
                 payload: {
                   from: authenticatedUserId,
                   messageId,
                   type: msgType,
                   content,
                   timestamp
                 }
               }));
             }
          } catch(e) { }
        }
      }

      // 3. WebRTC Signaling Routing
      if (type.startsWith('ws:call:')) {
        const { to } = payload;
        const recipientWs = connectedClients.get(to);
        
        if (recipientWs && recipientWs.readyState === 1) {
          recipientWs.send(JSON.stringify({
            type,
            payload: { ...payload, from: authenticatedUserId }
          }));
        } else if (type === 'ws:call:initiate') {
          ws.send(JSON.stringify({
            type: 'ws:call:rejected',
            payload: { callId: payload.callId, reason: 'offline' }
          }));
        }
      }

      // 4. Typing & Presence
      if (type === 'ws:typing:start' || type === 'ws:typing:stop') {
        const { to } = payload;
        const recipientWs = connectedClients.get(to);
        if (recipientWs && recipientWs.readyState === 1) {
          recipientWs.send(JSON.stringify({
            type: type === 'ws:typing:start' ? 'ws:typing' : 'ws:typing',
            payload: { from: authenticatedUserId, isTyping: type === 'ws:typing:start' }
          }));
        }
      }
      
      // Ping/Pong presence (KaiOS connection keep-alive)
      if (type === 'ws:ping') {
        ws.send(JSON.stringify({ type: 'ws:pong' }));
      }
    });

    ws.on('close', () => {
      if (authenticatedUserId) {
        connectedClients.delete(authenticatedUserId);
      }
    });
  });
}

module.exports = setupSocketHandler;
