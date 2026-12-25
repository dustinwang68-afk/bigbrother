import type { Relationship } from './types';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function pairKey(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export function getRelationship(
  relationships: Relationship[],
  guestA: string,
  guestB: string
): Relationship | undefined {
  const [a, b] = pairKey(guestA, guestB);
  return relationships.find((r) => pairKey(r.guestA, r.guestB)[0] === a && pairKey(r.guestA, r.guestB)[1] === b);
}

export function trust(relationships: Relationship[], guestA: string, guestB: string): number {
  return getRelationship(relationships, guestA, guestB)?.trustScore ?? 50; // 默认中立值
}

export function grudge(relationships: Relationship[], guestA: string, guestB: string): number {
  return getRelationship(relationships, guestA, guestB)?.grudgeScore ?? 0; // 默认无怨恨
}

function upsertRelationship(
  relationships: Relationship[],
  guestA: string,
  guestB: string,
  updater: (existing: Relationship) => Relationship
): Relationship[] {
  const [a, b] = pairKey(guestA, guestB);
  const existingIndex = relationships.findIndex((r) => {
    const [ra, rb] = pairKey(r.guestA, r.guestB);
    return ra === a && rb === b;
  });

  if (existingIndex === -1) {
    const fresh: Relationship = { guestA: a, guestB: b, trustScore: 50, grudgeScore: 0 };
    return [...relationships, updater(fresh)];
  }

  const next = [...relationships];
  next[existingIndex] = updater(next[existingIndex]);
  return next;
}

export function updateTrust(
  relationships: Relationship[],
  guestA: string,
  guestB: string,
  delta: number
): Relationship[] {
  return upsertRelationship(relationships, guestA, guestB, (existing) => ({
    ...existing,
    trustScore: clamp(existing.trustScore + delta, 0, 100),
  }));
}

export function updateGrudge(
  relationships: Relationship[],
  guestA: string,
  guestB: string,
  delta: number
): Relationship[] {
  return upsertRelationship(relationships, guestA, guestB, (existing) => ({
    ...existing,
    grudgeScore: clamp(existing.grudgeScore + delta, 0, 100),
  }));
}
