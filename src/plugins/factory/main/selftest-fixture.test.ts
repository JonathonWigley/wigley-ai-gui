import { describe, expect, it } from 'vitest';
import { decisionKey } from '../contract';
import { toDecideOf } from './schedule-join';
import { factoryFixtureState } from './selftest-fixture';

// Content validation of the sample week the self-test and the demo step
// hold: the counts and keys the page reads agree with the rows and the report
// they sit beside.
describe('factoryFixtureState', () => {
  const fixture = factoryFixtureState();
  const factories = fixture.report?.factories ?? [];
  const factoryNames = factories.map((factory) => factory.name);

  it.each(fixture.tasks.map((task) => [task.name, task] as const))(
    "%s's toDecide counts its factory's undecided cards",
    (_name, task) => {
      expect(
        task.toDecide,
        `fix ${task.name}'s toDecide in selftest-fixture.ts`,
      ).toBe(toDecideOf(fixture.report, task.factory, fixture.decisions));
    },
  );

  it('counts scheduled, ran and paused rows as the rows show them', () => {
    const { tasks } = fixture;
    const ranResults = ['ran', 'ran-late', 'ran-twice'];
    expect(fixture.week.counts).toMatchObject({
      scheduled: tasks.length,
      ran: tasks.filter((task) => ranResults.includes(task.result)).length,
      paused: tasks.filter((task) => task.result === 'paused').length,
    });
  });

  it('keys every failure to a finding the report lists', () => {
    const keys = factories.flatMap((factory) =>
      factory.candidates.map((candidate) =>
        decisionKey(factory.name, candidate.slug),
      ),
    );
    for (const key of Object.keys(fixture.failures)) {
      expect(keys, `failure ${key} names no finding`).toContain(key);
    }
  });

  it("names a report factory or none in every row's factory", () => {
    for (const task of fixture.tasks) {
      if (task.factory !== null) {
        expect(
          factoryNames,
          `${task.name} names factory ${task.factory}, which the report lacks`,
        ).toContain(task.factory);
      }
    }
  });
});
