// Types for PeerRoom.js (the LaddersNSlides / gms shared/net room plus `backlog`, kept as JS so fixes flow both ways).
export interface HostHandlers {
  room(code: string): void;
  join(id: string): void;
  message(id: string, msg: unknown): void;
  leave(id: string): void;
  error(err: { type?: string; message?: string }): void;
}
export interface GuestHandlers {
  connect(): void;
  message(from: 'host', msg: unknown): void;
  close(): void;
  error(err: { type?: string; message?: string }): void;
}
export interface PeerRoomOptions {
  prefix: string;
  max?: number;
  peerOptions?: object;
  retryMs?: number;
}
export declare class PeerRoom {
  constructor(handlers: HostHandlers | GuestHandlers, options: PeerRoomOptions);
  readonly connected: boolean;
  isHost: boolean;
  host(preferredCode?: string): void;
  join(code: string): void;
  send(id: string, msg: unknown): void;
  /** Bytes still waiting to go out to a guest: they pile up while its link is slow or dead. */
  backlog(id: string): number;
  broadcast(msg: unknown): void;
  toHost(msg: unknown): void;
  close(): void;
}
