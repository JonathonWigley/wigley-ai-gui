// The uuid that marks a command message the app wrote itself.

// The first group of the uuid on a command message the app wrote itself.
export const APP_COMMAND_UUID_PREFIX = '00000000-';

// `uuid` with its first group replaced by `APP_COMMAND_UUID_PREFIX`.
export function appCommandUuid(uuid: string): string {
  return `${APP_COMMAND_UUID_PREFIX}${uuid.slice(uuid.indexOf('-') + 1)}`;
}
