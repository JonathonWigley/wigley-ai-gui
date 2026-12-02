// One field at fault in an explain block's body: `path` names the field
// (`options[1].diagram.boxes[0].row`; `''` for the body itself) and `message`
// says what is wrong with it.
export interface FieldError {
  path: string;
  message: string;
}

// An explain block's body read into its model, or every field at fault in it.
export type ParseResult<T> =
  | { ok: true; model: T }
  | { ok: false; errors: FieldError[] };
