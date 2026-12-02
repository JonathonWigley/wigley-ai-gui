// The keys of `members`, which names each member of a union once.
export function membersOf<K extends string>(
  members: Record<K, true>,
): readonly K[] {
  return Object.keys(members) as K[];
}
