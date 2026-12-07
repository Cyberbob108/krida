import { io, Socket } from 'socket.io-client';

export function createQuizSocket(auth: Record<string, string>): Socket {
  return io('/', {
    auth,
    withCredentials: true,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 4000,
  });
}
