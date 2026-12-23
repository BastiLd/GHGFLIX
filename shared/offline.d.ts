export const SERVER_WAITS: number[];
export const NETWORK_WAITS: number[];
export const OFFLINE: string;
export const OFFLINE_WAITING: string;
export function waitForServer(reachable: () => unknown, back: () => void, over?: () => void): () => void;
