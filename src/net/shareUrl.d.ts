// Types for shareUrl.js (copy of gms shared/net).
export declare const isLocalhost: boolean;
/** The page address another device can open (this PC's LAN IP on localhost); null if there is none. */
export declare function shareablePageUrl(): Promise<string | null>;
