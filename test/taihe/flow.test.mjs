import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, FLOW_GUIDANCE, inject, name } from '../../lib/flow.js';

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function makeHarness(config = {}) {
  const registered = [];
  const sections = [];
  const calls = { goals: [], plan: [], schedule: [] };
  let goal;
  let goalCounter = 0;
  let plan = { active: false };
  let scheduleCounter = 0;
  const tasks = [
    {
      id: 'task-user',
      kind: 'rrule',
      rrule: 'DTSTART;TZID=Asia/Shanghai:20261231T090000\nRRULE:FREQ=DAILY;COUNT=1',
      title: '用户创建的提醒',
      prompt: 'user owned',
      scheduledAt: '2026-12-31T01:00:00.000Z',
      target: { kind: 'session', sessionId: 'user-session' },
      status: 'active',
      updatedAt: 'user-1',
      involvedSessionIds: ['user-session'],
      createdAt: '2026-12-30T00:00:00.000Z',
    },
    {
      id: 'task-own',
      kind: 'rrule',
      rrule: 'DTSTART;TZID=Asia/Shanghai:20261231T100000\nRRULE:FREQ=DAILY;COUNT=1',
      title: 'lead 创建的提醒',
      prompt: 'lead owned',
      scheduledAt: '2026-12-31T02:00:00.000Z',
      target: { kind: 'session', sessionId: 'lead-session' },
      status: 'active',
      updatedAt: 'own-1',
      involvedSessionIds: ['lead-session'],
      createdAt: '2026-12-30T00:00:00.000Z',
    },
    {
      id: 'task-own-ended',
      kind: 'rrule',
      rrule: 'DTSTART;TZID=Asia/Shanghai:20261230T100000\nRRULE:FREQ=DAILY;COUNT=1',
      title: '已结束',
      prompt: 'ended',
      scheduledAt: '2026-12-30T02:00:00.000Z',
      target: { kind: 'session', sessionId: 'lead-session' },
      status: 'ended',
      updatedAt: 'ended-1',
      involvedSessionIds: ['lead-session'],
      createdAt: '2026-12-29T00:00:00.000Z',
    },
  ];

  function assertRef(ref, current = goal) {
    if (!current) throw Object.assign(new Error('no current goal'), { code: 'GOAL_NOT_FOUND' });
    if (ref.id !== current.id || ref.revision !== current.revision) {
      throw Object.assign(new Error('stale goal revision'), { code: 'GOAL_REVISION_CONFLICT' });
    }
  }

  const goals = {
    get() {
      return clone(goal);
    },
    create(_agent, request) {
      calls.goals.push(['create', request]);
      if (goal && goal.phase !== 'complete') {
        throw Object.assign(new Error('a current goal already exists'), { code: 'GOAL_ALREADY_EXISTS' });
      }
      goalCounter += 1;
      goal = {
        id: `goal-${goalCounter}`,
        revision: 1,
        objective: request.objective,
        phase: 'active',
        roundsStarted: 0,
        maxGoalRounds: request.maxGoalRounds ?? 20,
        activation: 'armed',
      };
      return clone(goal);
    },
    edit(_agent, ref, request) {
      calls.goals.push(['edit', ref, request]);
      assertRef(ref);
      goal = {
        ...goal,
        ...(request.objective === undefined ? {} : { objective: request.objective }),
        ...(request.maxGoalRounds === undefined ? {} : { maxGoalRounds: request.maxGoalRounds }),
        revision: goal.revision + 1,
      };
      return clone(goal);
    },
    pause(_agent, ref) {
      calls.goals.push(['pause', ref]);
      assertRef(ref);
      goal = { ...goal, phase: 'paused', activation: 'disarmed', revision: goal.revision + 1 };
      return clone(goal);
    },
    resume(_agent, ref) {
      calls.goals.push(['resume', ref]);
      assertRef(ref);
      goal = { ...goal, phase: 'active', activation: 'armed', revision: goal.revision + 1 };
      return clone(goal);
    },
    complete(_agent, ref) {
      calls.goals.push(['complete', ref]);
      assertRef(ref);
      goal = { ...goal, phase: 'complete', activation: 'disarmed', revision: goal.revision + 1 };
      return clone(goal);
    },
    block(_agent, ref, reason) {
      calls.goals.push(['block', ref, reason]);
      assertRef(ref);
      goal = { ...goal, phase: 'blocked', activation: 'disarmed', blockedReason: reason, revision: goal.revision + 1 };
      return clone(goal);
    },
  };

  const planMode = {
    get() {
      return clone(plan);
    },
    set(_agent, active) {
      calls.plan.push(active);
      if (plan.active === active && plan.pending === undefined) return 'noop';
      if (plan.pending === active) {
        delete plan.pending;
        return 'cancelled';
      }
      plan = { active, ...(active ? { pending: true } : {}) };
      return 'queued';
    },
  };

  const schedule = {
    async catalog() {
      return clone(tasks);
    },
    async view({ id }) {
      const found = tasks.find((task) => task.id === id);
      return found ? clone(found) : { id, code: 'schedule_not_found' };
    },
    async create(request, actorSessionId) {
      calls.schedule.push(['create', request, actorSessionId]);
      scheduleCounter += 1;
      const task = {
        id: `task-new-${scheduleCounter}`,
        kind: request.timing.kind,
        ...(request.timing.kind === 'rrule' ? { rrule: request.timing.rrule } : {}),
        title: request.title,
        prompt: request.prompt,
        scheduledAt: '2026-12-31T03:00:00.000Z',
        target: request.target,
        status: 'active',
        updatedAt: 'new-1',
        involvedSessionIds: [actorSessionId],
        createdAt: '2026-12-30T00:00:00.000Z',
      };
      tasks.push(task);
      return clone(task);
    },
    async edit(request, actorSessionId) {
      calls.schedule.push(['edit', request, actorSessionId]);
      const index = tasks.findIndex((task) => task.id === request.id);
      if (index < 0) return { id: request.id, code: 'schedule_not_found' };
      const task = tasks[index];
      if (request.expectedUpdatedAt !== task.updatedAt) return { id: request.id, code: 'schedule_conflict' };
      if (request.action === 'delete') {
        tasks.splice(index, 1);
        return { id: request.id, deleted: true };
      }
      const next = { ...task };
      if (request.patch.title !== undefined) next.title = request.patch.title;
      if (request.patch.prompt !== undefined) next.prompt = request.patch.prompt;
      if (request.patch.timing?.kind === 'rrule') next.rrule = request.patch.timing.rrule;
      if (request.patch.target !== undefined) next.target = request.patch.target;
      if (request.patch.active !== undefined) next.status = request.patch.active ? 'active' : 'paused';
      next.updatedAt = `own-${task.updatedAt.split('-')[1]}-updated`;
      tasks[index] = next;
      return clone(next);
    },
  };

  const ctx = {
    tools: {
      register(definition) {
        registered.push(definition);
        return () => {
          const index = registered.indexOf(definition);
          if (index >= 0) registered.splice(index, 1);
        };
      },
    },
    systemPrompt: {
      section(section) {
        sections.push(section);
        return () => {
          const index = sections.indexOf(section);
          if (index >= 0) sections.splice(index, 1);
        };
      },
    },
    goals,
    planMode,
    schedule,
  };
  const dispose = apply(ctx, {
    maxActiveSchedulesPerSession: 1,
    goalBlockedAfterRounds: 3,
    ...config,
  });
  const tool = (toolName) => {
    const found = registered.find((entry) => entry.name === toolName);
    assert.ok(found, `tool not registered: ${toolName}`);
    return found;
  };
  const call = (toolName, args, exec) => tool(toolName).execute(args, exec);
  return {
    registered,
    sections,
    calls,
    tasks,
    dispose,
    tool,
    call,
    getGoal: () => clone(goal),
    setGoal: (value) => { goal = clone(value); },
    getPlan: () => clone(plan),
    setPlan: (value) => { plan = clone(value); },
  };
}

function leadExec(id = 'lead-session') {
  return {
    agent: {
      id,
      session: { id, header: { origin: 'user', cwd: 'C:\\work' } },
      ctx: { get() { return undefined; } },
    },
    signal: new AbortController().signal,
  };
}

function subagentExec() {
  return {
    agent: {
      id: 'child-session',
      session: { id: 'child-session', header: { origin: 'subagent', cwd: 'C:\\work' } },
      ctx: { get() { return undefined; } },
    },
    signal: new AbortController().signal,
  };
}

test('flow plugin registers lead tools, one user-supremacy section and safe schemas', async () => {
  const harness = makeHarness();
  assert.equal(name, 'tool-weiyang-flow');
  assert.deepEqual([...inject].sort(), ['goals', 'planMode', 'schedule', 'systemPrompt', 'tools']);
  assert.deepEqual(harness.registered.map((entry) => entry.name).sort(), [
    'create_goal', 'get_goal', 'plan_enter', 'plan_status',
    'schedule_create', 'schedule_edit', 'schedule_list', 'schedule_view', 'update_goal',
  ]);
  assert.equal(harness.sections.length, 1);
  assert.equal(harness.sections[0].name, 'weiyang:flow-authority');
  assert.equal(harness.sections[0].order, 74);
  assert.equal(harness.sections[0].interpolate, false);
  assert.equal(harness.sections[0].text, FLOW_GUIDANCE);
  assert.match(harness.sections[0].text, /用户始终是最高权限者/);
  assert.match(harness.sections[0].text, /phase=paused/);
  assert.match(harness.sections[0].text, /exit_plan_mode/);
  assert.match(harness.sections[0].text, /expectedUpdatedAt/);
  for (const definition of harness.registered) {
    assert.equal(definition.host, 'bound');
    assert.equal(definition.parameters.type, 'object');
    assert.equal(definition.parameters.additionalProperties, false);
    assert.equal(definition.output.schema.type, 'object');
    assert.equal(typeof definition.execute, 'function');
    assert.equal(typeof definition.output.render, 'function');
  }
  assert.equal(harness.registered.some((entry) => /plan_(leave|exit)|goal_clear/.test(entry.name)), false);
  const empty = await harness.call('get_goal', {}, leadExec());
  assert.deepEqual(empty.data, { goal: null });
  harness.dispose();
  harness.dispose();
  assert.equal(harness.registered.length, 0);
  assert.equal(harness.sections.length, 0);
});

test('plan_enter lets the lead start planning but never overrides active or user-approved exit state', async () => {
  const harness = makeHarness();
  const exec = leadExec();
  const before = await harness.call('plan_status', {}, exec);
  assert.deepEqual(before.data, { active: false });
  const entered = await harness.call('plan_enter', {}, exec);
  assert.equal(entered.ok, true);
  assert.equal(entered.data.changed, true);
  assert.equal(entered.data.outcome, 'queued');
  assert.deepEqual(harness.calls.plan, [true]);
  assert.equal(harness.getPlan().active, true);
  const again = await harness.call('plan_enter', {}, exec);
  assert.equal(again.data.changed, false);
  assert.deepEqual(harness.calls.plan, [true]);

  // Logged active with a pending exit is still a user-owned decision; lead must not cancel it.
  harness.setPlan({ active: true });
  const active = await harness.call('plan_enter', {}, exec);
  assert.equal(active.data.changed, false);
  assert.deepEqual(harness.calls.plan, [true]);
  assert.equal(harness.registered.some((entry) => entry.name === 'exit_plan_mode'), false);
  harness.dispose();
});

test('subagents never receive lead flow authority', async () => {
  const harness = makeHarness();
  const exec = subagentExec();
  for (const [tool, args] of [
    ['plan_enter', {}],
    ['create_goal', { objective: 'child goal' }],
    ['schedule_create', {
      title: 'child task',
      prompt: 'should not exist',
      rrule: 'DTSTART;TZID=Asia/Shanghai:20261231T090000\nRRULE:FREQ=DAILY;COUNT=1',
      target: 'this_session',
    }],
  ]) {
    const result = await harness.call(tool, args, exec);
    assert.equal(result.ok, false);
    assert.equal(result.error, 'WEIYANG_FLOW_LEAD_ONLY');
  }
  assert.deepEqual(harness.calls.plan, []);
  assert.equal(harness.calls.goals.length, 0);
  assert.equal(harness.calls.schedule.length, 0);
  harness.dispose();
});

test('lead manages active goals, while paused goals remain an immutable user veto', async () => {
  const harness = makeHarness();
  const exec = leadExec();
  const created = await harness.call('create_goal', { objective: '完成未央流程治理', max_goal_rounds: 4 }, exec);
  assert.equal(created.ok, true);
  assert.equal(created.data.goal.phase, 'active');
  assert.equal(created.data.goal.maxGoalRounds, 4);
  let current = harness.getGoal();

  const edited = await harness.call('update_goal', {
    goal_id: current.id,
    revision: current.revision,
    action: 'edit',
    objective: '完成并验证未央流程治理',
    max_goal_rounds: 5,
  }, exec);
  assert.equal(edited.ok, true);
  assert.equal(edited.data.goal.objective, '完成并验证未央流程治理');
  assert.equal(edited.data.goal.maxGoalRounds, 5);
  current = harness.getGoal();

  const paused = await harness.call('update_goal', {
    goal_id: current.id,
    revision: current.revision,
    action: 'pause',
  }, exec);
  assert.equal(paused.ok, true);
  assert.equal(paused.data.goal.phase, 'paused');
  current = harness.getGoal();
  const pausedSnapshot = JSON.stringify(current);
  const callsBefore = harness.calls.goals.length;

  for (const [action, extra] of [
    ['edit', { objective: 'lead tries to take over' }],
    ['resume', {}],
    ['complete', {}],
    ['blocked', { blocked_reason: 'lead tries to block user goal' }],
  ]) {
    const result = await harness.call('update_goal', {
      goal_id: current.id,
      revision: current.revision,
      action,
      ...extra,
    }, exec);
    assert.equal(result.ok, false);
    assert.equal(result.error, 'WEIYANG_FLOW_USER_PAUSED');
  }
  assert.equal(JSON.stringify(harness.getGoal()), pausedSnapshot);
  assert.equal(harness.calls.goals.length, callsBefore);

  // The user resumes through the user-facing path; only then can the lead continue.
  harness.setGoal({ ...current, phase: 'active', activation: 'armed', revision: current.revision + 1 });
  current = harness.getGoal();
  const completed = await harness.call('update_goal', {
    goal_id: current.id,
    revision: current.revision,
    action: 'complete',
  }, exec);
  assert.equal(completed.ok, true);
  assert.equal(completed.data.goal.phase, 'complete');

  const next = await harness.call('create_goal', { objective: '新目标' }, exec);
  assert.equal(next.ok, true);
  current = harness.getGoal();
  harness.setGoal({ ...current, roundsStarted: 2 });
  current = harness.getGoal();
  const tooEarly = await harness.call('update_goal', {
    goal_id: current.id,
    revision: current.revision,
    action: 'blocked',
    blocked_reason: 'same blocker',
  }, exec);
  assert.equal(tooEarly.ok, false);
  assert.equal(tooEarly.error, 'WEIYANG_FLOW_BLOCK_THRESHOLD');
  harness.setGoal({ ...current, roundsStarted: 3 });
  current = harness.getGoal();
  const blocked = await harness.call('update_goal', {
    goal_id: current.id,
    revision: current.revision,
    action: 'blocked',
    blocked_reason: 'same blocker',
  }, exec);
  assert.equal(blocked.ok, true);
  assert.equal(blocked.data.goal.phase, 'blocked');
  current = harness.getGoal();
  const resumed = await harness.call('update_goal', {
    goal_id: current.id,
    revision: current.revision,
    action: 'resume',
  }, exec);
  assert.equal(resumed.ok, true);
  assert.equal(resumed.data.goal.phase, 'active');
  harness.dispose();
});

test('schedules are lead-owned, concurrency-guarded, user-separated and capped', async () => {
  const harness = makeHarness();
  const exec = leadExec();
  const listed = await harness.call('schedule_list', {}, exec);
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.data.items.map((task) => task.id), ['task-own', 'task-own-ended']);
  assert.equal(listed.data.total, 2);
  assert.equal('involvedSessionIds' in listed.data.items[0], false);
  const activeOnly = await harness.call('schedule_list', { active: true }, exec);
  assert.deepEqual(activeOnly.data.items.map((task) => task.id), ['task-own']);

  const foreignView = await harness.call('schedule_view', { id: 'task-user' }, exec);
  assert.equal(foreignView.ok, false);
  assert.equal(foreignView.error, 'schedule_not_found');
  const foreignEdit = await harness.call('schedule_edit', {
    id: 'task-user',
    action: 'delete',
    expectedUpdatedAt: 'user-1',
  }, exec);
  assert.equal(foreignEdit.ok, false);
  assert.equal(foreignEdit.error, 'schedule_not_found');

  const noExpected = await harness.call('schedule_edit', { id: 'task-own', action: 'update', title: 'x' }, exec);
  assert.equal(noExpected.error, 'WEIYANG_FLOW_INVALID_INPUT');
  const stale = await harness.call('schedule_edit', {
    id: 'task-own',
    action: 'update',
    title: 'stale write',
    expectedUpdatedAt: 'wrong-revision',
  }, exec);
  assert.equal(stale.ok, false);
  assert.equal(stale.error, 'schedule_conflict');

  const createArgs = {
    title: 'lead 自主提醒',
    prompt: '检查状态',
    rrule: 'DTSTART;TZID=Asia/Shanghai:20261231T090000\nRRULE:FREQ=DAILY;COUNT=1',
    target: 'this_session',
  };
  const capped = await harness.call('schedule_create', createArgs, exec);
  assert.equal(capped.ok, false);
  assert.equal(capped.error, 'WEIYANG_FLOW_SCHEDULE_LIMIT');
  assert.equal(harness.calls.schedule.some(([operation]) => operation === 'create'), false);

  const paused = await harness.call('schedule_edit', {
    id: 'task-own',
    action: 'update',
    active: false,
    expectedUpdatedAt: 'own-1',
  }, exec);
  assert.equal(paused.ok, true);
  assert.equal(paused.data.task.status, 'paused');
  const pausedStamp = paused.data.task.updatedAt;

  const created = await harness.call('schedule_create', createArgs, exec);
  assert.equal(created.ok, true);
  assert.ok(harness.calls.schedule.some(([operation, request, actor]) => operation === 'create' && actor === 'lead-session' && request.target.sessionId === 'lead-session'));
  const newId = created.data.task.id;

  const reactivate = await harness.call('schedule_edit', {
    id: 'task-own',
    action: 'update',
    active: true,
    expectedUpdatedAt: pausedStamp,
  }, exec);
  assert.equal(reactivate.ok, false);
  assert.equal(reactivate.error, 'WEIYANG_FLOW_SCHEDULE_LIMIT');

  const deleted = await harness.call('schedule_edit', {
    id: newId,
    action: 'delete',
    expectedUpdatedAt: 'new-1',
  }, exec);
  assert.equal(deleted.ok, true);
  assert.deepEqual(deleted.data, { id: newId, deleted: true });
  assert.equal(harness.tasks.some((task) => task.id === 'task-user'), true);
  harness.dispose();
});
