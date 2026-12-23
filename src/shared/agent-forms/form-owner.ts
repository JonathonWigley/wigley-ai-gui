export interface FormOwner {
  rowId: string | null;
  sessionId: string | null;
  pastSessionIds?: readonly string[];
}

export interface PastIdClaims {
  isHeldBy(rowId: string, hostSessionId: string): boolean;
}

export function holdsHostId(
  holder: Pick<FormOwner, 'sessionId' | 'pastSessionIds'>,
  hostSessionId: string,
): boolean {
  const { sessionId, pastSessionIds = [] } = holder;
  return sessionId === hostSessionId || pastSessionIds.includes(hostSessionId);
}

export function ownsForm(
  owner: FormOwner,
  form: { session_id: string | null; row_id?: string | null },
  claims: PastIdClaims,
): boolean {
  const { session_id: hostSessionId, row_id: madeInRow = null } = form;
  if (hostSessionId === null || !holdsHostId(owner, hostSessionId)) {
    return false;
  }
  return (
    madeInRow === null ||
    madeInRow === owner.rowId ||
    !claims.isHeldBy(madeInRow, hostSessionId)
  );
}
