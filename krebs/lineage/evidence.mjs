// Evidence retained in an authority cut must be readable without inference.
export const validEvidence = value => value !== null && typeof value === "object" && !Array.isArray(value) && ["source", "ref", "observed_at", "actor_member_uuid"].every(key => typeof value[key] === "string" && value[key].length > 0);
export const validOriginEvidence = (origin, value) => origin === "unknown" && value === null || validEvidence(value);
