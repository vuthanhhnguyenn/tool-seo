/** Rows keep a numeric `id`; MongoDB documents keep it in `_id`. */
export function fromDoc<T extends { _id: number }>(
  doc: T,
): Omit<T, '_id'> & { id: number } {
  const { _id, ...rest } = doc;
  return { ...rest, id: _id };
}

export function toDoc<T extends { id: number }>(
  row: T,
): Omit<T, 'id'> & { _id: number } {
  const { id, ...rest } = row;
  return { ...rest, _id: id };
}
