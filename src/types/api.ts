export interface AuthConfig {
  apiKey: string;
  uid: string;
  /** Optional bearer token (JWT). The app only sends Authorization when it has one. */
  token?: string;
}

/** A record as the API may send it: an optional field may also come null (#522), and an update sends it back so. */
export type WithNulls<T> = { [K in keyof T]: undefined extends T[K] ? T[K] | null : T[K] };
