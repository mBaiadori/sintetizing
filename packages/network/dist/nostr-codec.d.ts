import { DocUniverse } from "@sintetizing/wire";
import { type Event } from "nostr-tools";
/**
 * Evento regular (imutável) reservado para pacotes TLV assinados de governança (.cmnt, .memb, .stze, .snap).
 */
export declare const SINTETIZE_NOSTR_KIND = 4545;
/**
 * Evento regular reservado para mensagens leves de debate (.chat) em assuntos.
 */
export declare const SINTETIZE_CHAT_NOSTR_KIND = 4546;
/**
 * Evento endereçável/substituível (NIP-33) reservado para rascunhos vivos (.chat) por autor/assunto.
 */
export declare const SINTETIZE_DRAFT_NOSTR_KIND = 30545;
/**
 * Evento efêmero/assinado de autorização Blossom (BUD-02) para upload de mídia.
 */
export declare const BLOSSOM_UPLOAD_AUTH_KIND = 24242;
export interface DecodedNostrPacket {
    readonly eventId: string;
    readonly createdAt: number;
    readonly nostrPubkey: string;
    readonly communityId: string;
    readonly universe: DocUniverse;
    readonly docIdHex: string;
    readonly rawBytes: Uint8Array;
}
export interface EncodedNostrPacket {
    readonly event: Event;
    readonly docIdHex: string;
    readonly universe: DocUniverse;
}
export interface InvitePayload {
    readonly communityId: string;
    readonly proofBytes: Uint8Array;
    readonly relays: readonly string[];
    readonly endorsementBytes?: Uint8Array | undefined;
}
export declare function bytesToBase64(bytes: Uint8Array): string;
export declare function base64ToBytes(b64: string): Uint8Array;
/**
 * Deriva deterministicamente uma chave secp256k1 por comunidade para o envelope Nostr,
 * evitando correlação pública entre comunidades enquanto mantém a identidade Ed25519 soberana.
 */
export declare function deriveNostrSecretKey(ed25519PrivateKey: Uint8Array, communityId: string): Uint8Array;
/**
 * Empacota um documento binário TLV assinado dentro de um evento Nostr NIP-01.
 */
export declare function encodePacketToNostrEvent(rawPacket: Uint8Array, communityId: string, ed25519PrivateKey: Uint8Array): Promise<EncodedNostrPacket>;
/**
 * Decodifica e valida um evento Nostr (NIP-01 + teto 100 KB + SHA-256 + Ed25519 + TLV).
 */
export declare function decodeAndVerifyNostrEvent(event: Event): Promise<DecodedNostrPacket | null>;
export declare function deriveNostrPubkeyHex(ed25519PrivateKey: Uint8Array, communityId: string): string;
/**
 * Codifica um convite assinado (communityId + 116B INVITE_PROOF + 96B INVITE_ENDORSEMENT opcional + relays) para compartilhamento fácil.
 */
export declare function encodeInviteCode(input: InvitePayload): string;
/**
 * Decodifica uma string stze-inv:... validando estrutura e tamanho da prova binária (e endosso opcional).
 */
export declare function decodeInviteCode(rawCode: string): InvitePayload;
/**
 * Gera o cabeçalho `Authorization: Nostr <base64>` (Blossom kind 24242)
 * assinado com a chave derivada da comunidade para autenticar `PUT /upload`.
 */
export declare function createBlossomUploadAuthHeader(ed25519PrivateKey: Uint8Array, communityId: string, sha256Hex: string, nowSec?: number): string;
//# sourceMappingURL=nostr-codec.d.ts.map