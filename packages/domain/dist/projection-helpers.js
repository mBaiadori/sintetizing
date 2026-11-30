import { readCurrencyBlock, readFieldLinkBlock, readFieldMediaBlock, readFieldSubtitleBlock, readFieldTableBlock, readFieldTextBlock, readFieldValueBlock, readLawArticleBlock, Tag, } from "@sintetizing/wire";
export const DAY_MS = 86_400_000;
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
/**
 * Calcula quantos apoios são necessários para atingir o quórum percentual arredondado para cima.
 */
export function computeQuorumRequired(activeCount, quorumPct) {
    if (activeCount <= 0 || quorumPct <= 0) {
        return 0;
    }
    return Math.ceil((activeCount * quorumPct) / 100);
}
export function compareChronological(a, b) {
    if (a.timestampMs !== b.timestampMs) {
        return a.timestampMs - b.timestampMs;
    }
    if ((a.seq ?? 0) !== (b.seq ?? 0)) {
        return (a.seq ?? 0) - (b.seq ?? 0);
    }
    return a.docIdHex.localeCompare(b.docIdHex);
}
export function isNewerSeqOrTime(candidate, current) {
    if (candidate.seq !== current.seq) {
        return candidate.seq > current.seq;
    }
    if (candidate.timestampMs !== current.timestampMs) {
        return candidate.timestampMs > current.timestampMs;
    }
    return candidate.docIdHex > current.docIdHex;
}
export function getLastActivityAt(member, targetMs) {
    if (member.joinedAtMs > targetMs) {
        return null;
    }
    if (member.leftAtMs !== null && member.leftAtMs <= targetMs) {
        return null;
    }
    const list = member.activityTimestamps;
    let lo = 0;
    let hi = list.length - 1;
    let best = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (list[mid] <= targetMs) {
            best = list[mid];
            lo = mid + 1;
        }
        else {
            hi = mid - 1;
        }
    }
    return best >= 0 ? best : member.joinedAtMs;
}
export function getActiveMembersSetAt(membersMap, inactivityDays, targetMs) {
    const active = new Set();
    for (const member of membersMap.values()) {
        const lastTs = getLastActivityAt(member, targetMs);
        if (lastTs === null) {
            continue;
        }
        if (lastTs <= 0 || targetMs - lastTs <= inactivityDays * DAY_MS) {
            active.add(member.pubHex);
        }
    }
    return active;
}
export function getConfigEntryActiveAt(timeline, targetMs) {
    for (let i = timeline.length - 1; i >= 0; i -= 1) {
        const entry = timeline[i];
        if (entry.activatedAtMs <= targetMs) {
            return entry;
        }
    }
    return timeline[0] ?? null;
}
export function extractProposalFields(doc, rawBody) {
    const fields = [];
    let idx = 0;
    for (const block of doc.blocks) {
        switch (block.tag) {
            case Tag.FIELD_SUBTITLE:
                fields.push({ kind: "SUBTITLE", ...readFieldSubtitleBlock(block) });
                break;
            case Tag.FIELD_TEXT:
                fields.push({ kind: "TEXT", ...readFieldTextBlock(block) });
                break;
            case Tag.FIELD_VALUE:
                fields.push({ kind: "VALUE", ...readFieldValueBlock(block) });
                break;
            case Tag.CURRENCY: {
                const c = readCurrencyBlock(block);
                fields.push({
                    kind: "VALUE",
                    fieldId: `currency-${idx}`,
                    label: c.label,
                    amountCents: c.cents,
                    unit: "BRL",
                });
                break;
            }
            case Tag.FIELD_LINK:
                fields.push({ kind: "LINK", ...readFieldLinkBlock(block) });
                break;
            case Tag.FIELD_MEDIA:
                fields.push({ kind: "MEDIA", ...readFieldMediaBlock(block) });
                break;
            case Tag.FIELD_TABLE:
                fields.push({ kind: "TABLE", ...readFieldTableBlock(block) });
                break;
            case Tag.LAW_ARTICLE: {
                const a = readLawArticleBlock(block);
                fields.push({
                    kind: "ARTICLE",
                    fieldId: `article-${a.articleNum}-${idx}`,
                    label: `Art. ${a.articleNum}`,
                    articleNum: a.articleNum,
                    text: a.text,
                });
                break;
            }
            default:
                break;
        }
        idx += 1;
    }
    if (fields.length === 0 && rawBody.length > 0) {
        fields.push({
            kind: "TEXT",
            fieldId: "body",
            label: "Descrição",
            text: rawBody,
        });
    }
    return fields;
}
//# sourceMappingURL=projection-helpers.js.map