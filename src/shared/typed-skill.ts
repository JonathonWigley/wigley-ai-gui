import { readWrittenBy } from './written-by';

export interface TypedSkill {
  skill: string;
  args: string;
}

// The skill a sent message names when it begins with `/`, as a harness reports it in `skillStarted`; null for any
// other message. A written-by mark is no part of the message, so `args` leaves it out.
export function typedSkill(text: string): TypedSkill | null {
  const match = /^\/(\S+)(.*)$/s.exec(readWrittenBy(text).text);
  if (match === null) {
    return null;
  }
  return { skill: match[1], args: match[2].trim() };
}
