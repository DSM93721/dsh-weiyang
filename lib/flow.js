// Preset-scoped flow governance for the Weiyang lead (ported from Taihe 0.9.0).
//
// Built-in goal and schedule tools keep user-only gates that cannot be changed
// by prompt text alone. This module replaces their model-facing rows inside the
// Weiyang preset and exposes explicit lead authority with structural user vetoes:
//   - goals in `paused` phase belong to the user and are immutable to the lead;
//   - plan mode can be entered by the lead, but exit still requires user review
//     through exit_plan_mode or the user's /plan off command;
//   - scheduled tasks are limited to tasks involving this lead session, require
//     optimistic concurrency on edit/delete, and are capped per session;
//   - subagents never receive lead authority at execution time.
//
// The module imports no DSH or third-party package: the preset supplies the
// services and this module registers raw tool definitions on their registries.

export const name = 'tool-weiyang-flow';
export const inject = ['tools', 'systemPrompt', 'planMode', 'goals', 'schedule'];

export const FLOW_GUIDANCE = [
  '流程治理权（未央 lead）：在未央预设中，顶层 lead（原始会话根代理，不是 subagent）可以无需逐次请示用户，自行管理四类流程。用户始终是最高权限者；用户明确停止、暂停、撤销、改动、限制或要求先征询时，立即服从并停止相应自主管理。',
  '① 待办：直接用 `todo_write` 创建、调整、完成或清空本会话清单；工作项变化时及时维护，简单单步任务可不建清单。',
  '② 计划模式：用 `plan_status` 查看、用 `plan_enter` 由 lead 自行进入计划模式。lead 不能直接退出计划模式：完成计划后必须用 `exit_plan_mode` 提交用户审阅，或等用户用 `/plan off` 解除。用户已开启计划模式时同样适用；不得绕过审批继续执行。',
  '③ 长期目标：用 `get_goal` 读取，用 `create_goal` 自行建立本会话长期目标，用 `update_goal` 按最新 id/revision 执行 edit、pause、resume、complete 或 blocked。`resume` 只可用于 active 但未 armed 或 blocked 的目标；任何 `phase=paused` 的目标都是用户保留的否决，lead 不得 edit、resume、complete、blocked 或覆盖它，只能等用户通过 `/goal resume` 或界面恢复。blocked 须写具体 blocked_reason，且至少经过配置的连续轮数（默认 3）。lead 不提供清除目标操作，清除、暂停后的恢复和最终否决属于用户。',
  '④ 定时任务：用 `schedule_list`、`schedule_view`、`schedule_create`、`schedule_edit` 管理本会话参与的任务。lead 可自行创建、修改、暂停、恢复或删除自己有权管理的任务，但只能看到和改动 involvedSessionIds 含当前 lead 会话的任务；用户或其他会话的任务不可见、不可改。每次 update/delete 必须带上次读取的 `expectedUpdatedAt`；冲突时重新读取并让用户决定。每个 lead 会话最多保留配置数量的 active 任务（默认 5）；不创建无停止条件的无限高频任务。',
  '用户保留 `/plan`、`/goal`、日程页面、停止/中断、审批和直接改动的全部权力。自主创建或调整流程项后，在当轮向用户简要说明改了什么、为什么以及如何撤销。工具返回冲突、权限拒绝或用户暂停标记时，不换名绕过。',
].join('\n');

const FLOW_OUTPUT = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    text: { type: 'string' },
    error: { type: 'string' },
    data: { type: 'object', additionalProperties: true },
  },
  required: ['ok', 'text'],
  additionalProperties: true,
};

const EMPTY_PARAMETERS = { type: 'object', properties: {}, additionalProperties: false };

const RRULE_HELP = 'Supported RFC 5545 subset: one DTSTART line, a newline, and one RRULE line. DTSTART ends in Z for UTC or carries TZID with an IANA time zone; a fixed offset such as UTC+5 is Etc/GMT-5, with the sign reversed. DTSTART must name an existing local time. A TZID rule keeps local clock time across daylight-saving changes; generated nonexistent local times are skipped, and repeated ones occur once, at the earlier instant. DTSTART may be in the past; delivery starts with the first occurrence after creation. A one-time delivery is RRULE:FREQ=DAILY;COUNT=1. No SECONDLY; BYSECOND takes one value. COUNT is at most 1000; use UNTIL for longer rules. MINUTELY and HOURLY accept no BY parts, so select clock times with DAILY or WEEKLY plus BYHOUR and BYMINUTE. BYMONTHDAY and ordinal BYDAY require MONTHLY or YEARLY; BYYEARDAY and BYWEEKNO require YEARLY. Ordinal BYDAY cannot combine with BYWEEKNO. Each FREQ period allows at most 10080 candidates before BYSETPOS, which accepts at most 31 values. UNTIL is a UTC instant ending in Z. Example: "DTSTART;TZID=Asia/Singapore:20260901T080000\\nRRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1"';
const TARGET_CHOICES = ['this_session', 'new_once', 'new'];
const TARGET_HELP = 'this_session delivers to this session; new_once delivers to the same new session every time, opened at the first delivery; new opens a different new session for every delivery. New sessions use this session\'s working directory and preset. Use this_session for reminders or this conversation; use new_once/new for independent recurring work.';
const TARGET_CHOICES_SCHEMA = { type: 'string', enum: TARGET_CHOICES, description: TARGET_HELP };
const GOAL_ACTIONS = ['edit', 'pause', 'resume', 'complete', 'blocked'];
const SCHEDULE_PATCH_FIELDS = ['title', 'prompt', 'rrule', 'target', 'active'];

function renderFlow(_args, value) {
  return [{ type: 'text', text: typeof value?.text === 'string' ? value.text : JSON.stringify(value) }];
}

function ok(text, data = {}) {
  return { ok: true, text, data };
}

function fail(code, text, data) {
  return data === undefined ? { ok: false, error: code, text } : { ok: false, error: code, text, data };
}

function errorResult(error, prefix) {
  const code = typeof error?.code === 'string' && error.code ? error.code : 'WEIYANG_FLOW_FAILED';
  const message = typeof error?.message === 'string' && error.message ? error.message : String(error);
  return fail(code, `${prefix}：${message}`);
}

function resolveConfig(config = {}) {
  const maxActive = config.maxActiveSchedulesPerSession ?? 5;
  const blockedAfter = config.goalBlockedAfterRounds ?? 3;
  if (!Number.isSafeInteger(maxActive) || maxActive < 1 || maxActive > 50) {
    throw new TypeError('maxActiveSchedulesPerSession must be a safe integer from 1 to 50');
  }
  if (!Number.isSafeInteger(blockedAfter) || blockedAfter < 1) {
    throw new TypeError('goalBlockedAfterRounds must be a positive safe integer');
  }
  return { maxActive, blockedAfter };
}

function requireLead(exec) {
  const agent = exec?.agent;
  if (!agent || !agent.session || typeof agent.session.id !== 'string' || agent.session.id.length === 0) {
    return { error: fail('WEIYANG_FLOW_AGENT_REQUIRED', '流程操作要求当前存在一个具名 lead 会话；未执行。') };
  }
  if (agent.session.header?.origin === 'subagent') {
    return { error: fail('WEIYANG_FLOW_LEAD_ONLY', '只有顶层 lead 可管理流程；subagent 不得创建、修改、暂停、恢复或清除待办之外的流程项（待办仅限自身且不影响 lead 的流程权限）。') };
  }
  return { agent };
}

function taskOwnedBy(task, sessionId) {
  return Array.isArray(task?.involvedSessionIds) && task.involvedSessionIds.includes(sessionId);
}

function safeTask(task) {
  if (!task || typeof task !== 'object') return task;
  const {
    involvedSessionIds: _involved,
    createdAt: _created,
    executionActive: _execution,
    deliveryFloorEndsAt: _floor,
    ...safe
  } = task;
  return safe;
}

function resolveTarget(agent, target) {
  if (target === 'this_session') return { kind: 'session', sessionId: agent.session.id };
  let workspaceId;
  let agentPreset;
  try {
    workspaceId = agent.ctx?.get?.('workspaceRegistry')?.resolveBySession(agent.session.id)?.id;
    agentPreset = agent.ctx?.get?.('agentPresets')?.composedPreset(agent.ctx);
  } catch {
    workspaceId = undefined;
    agentPreset = undefined;
  }
  const cwd = workspaceId === undefined ? agent.session.header?.cwd : undefined;
  return {
    kind: target,
    create: {
      ...(workspaceId === undefined ? {} : { workspaceId }),
      ...(cwd === undefined ? {} : { cwd }),
      ...(agentPreset === undefined ? {} : { agentPreset }),
    },
  };
}

function jsonText(value) {
  return JSON.stringify(value);
}

export function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig);
  const disposers = [];
  const registerTool = (definition) => {
    const dispose = ctx.tools.register({ ...definition, host: 'bound', output: { schema: FLOW_OUTPUT, render: renderFlow } });
    if (typeof dispose === 'function') disposers.push(dispose);
  };

  if (ctx.systemPrompt && typeof ctx.systemPrompt.section === 'function') {
    const dispose = ctx.systemPrompt.section({
      name: 'weiyang:flow-authority',
      order: 74,
      interpolate: false,
      retirement: 'The weiyang:flow-authority guidance no longer applies.',
      text: FLOW_GUIDANCE,
    });
    if (typeof dispose === 'function') disposers.push(dispose);
  }

  registerTool({
    name: 'plan_status',
    description: 'Read the current Weiyang session plan-mode state. Plan mode is a planning discipline, not an enforced sandbox.',
    parameters: EMPTY_PARAMETERS,
    isConcurrencySafe: () => true,
    execute: async (_args, exec) => {
      const lead = requireLead(exec);
      if (lead.error) return lead.error;
      try {
        const state = ctx.planMode.get(lead.agent);
        return ok(jsonText(state), state);
      } catch (error) {
        return errorResult(error, 'plan_status 失败');
      }
    },
  });

  registerTool({
    name: 'plan_enter',
    description: 'Have the top-level lead enter plan mode on its own authority. It cannot leave plan mode directly: present the plan with exit_plan_mode for user review, or wait for the user\'s /plan off. Calling when plan mode is already active is a no-op and never overrides a pending user decision.',
    parameters: EMPTY_PARAMETERS,
    execute: async (_args, exec) => {
      const lead = requireLead(exec);
      if (lead.error) return lead.error;
      try {
        const before = ctx.planMode.get(lead.agent);
        if (before.active) {
          return ok('计划模式已激活。lead 不能直接退出；请用 exit_plan_mode 提交用户审阅，或等待用户执行 /plan off。', { ...before, changed: false });
        }
        if (before.pending === true) {
          return ok('计划模式进入已在排队，将在下一个被接受的步骤生效；无需重复调用。', { ...before, changed: false });
        }
        const outcome = ctx.planMode.set(lead.agent, true);
        if (outcome === 'noop' || outcome === 'cancelled') {
          return ok(`计划模式状态未改变（${outcome}）。`, { ...before, outcome, changed: false });
        }
        return ok(`已请求进入计划模式（${outcome}）。从下一个被接受的步骤起按计划纪律先探索和设计，不执行改动；用 exit_plan_mode 提交用户审阅。`, { ...before, pending: outcome === 'queued', outcome, changed: true });
      } catch (error) {
        return errorResult(error, 'plan_enter 失败');
      }
    },
  });

  registerTool({
    name: 'get_goal',
    description: 'Read the current session goal, including the exact id and revision required by update_goal. Available to the top-level lead; users retain their own goal controls.',
    parameters: EMPTY_PARAMETERS,
    isConcurrencySafe: () => true,
    execute: async (_args, exec) => {
      const lead = requireLead(exec);
      if (lead.error) return lead.error;
      try {
        const goal = ctx.goals.get(lead.agent);
        const value = goal === undefined ? { goal: null } : { goal };
        return ok(jsonText(value), value);
      } catch (error) {
        return errorResult(error, 'get_goal 失败');
      }
    },
  });

  registerTool({
    name: 'create_goal',
    description: 'Create and arm a persisted long-running goal for this session on the top-level lead\'s own authority. No per-action user request is required; still obey user instructions and report the goal. Paused user-owned goals cannot be replaced. Use for substantial multi-round work, not single-turn tasks.',
    parameters: {
      type: 'object',
      properties: {
        objective: { type: 'string', description: 'Concrete completion objective inferred from user intent or the lead\'s current responsibility.' },
        max_goal_rounds: { type: 'number', description: 'Optional positive safe-integer cap on automatic continuation rounds.' },
      },
      required: ['objective'],
      additionalProperties: false,
    },
    execute: async (args, exec) => {
      const lead = requireLead(exec);
      if (lead.error) return lead.error;
      const objective = typeof args?.objective === 'string' ? args.objective.trim() : '';
      if (!objective) return fail('WEIYANG_FLOW_INVALID_INPUT', 'create_goal 需要非空 objective。');
      if (args.max_goal_rounds !== undefined && (!Number.isSafeInteger(args.max_goal_rounds) || args.max_goal_rounds < 1)) {
        return fail('WEIYANG_FLOW_INVALID_INPUT', 'max_goal_rounds 必须是正整数。');
      }
      try {
        const goal = ctx.goals.create(lead.agent, {
          objective,
          ...(args.max_goal_rounds === undefined ? {} : { maxGoalRounds: args.max_goal_rounds }),
        });
        return ok(`已建立长期目标（自报由 lead 自主管理）：${goal.id}。用户可随时通过 /goal、界面或指令暂停、清除或否决。\n${jsonText(goal)}`, { goal });
      } catch (error) {
        return errorResult(error, 'create_goal 失败');
      }
    },
  });

  registerTool({
    name: 'update_goal',
    description: 'Update the current session goal by exact id and revision. The top-level lead may edit, pause, resume an active-but-disarmed or blocked goal, complete, or report blocked. A paused goal is a user-held veto: the lead cannot edit, resume, complete, block, or overwrite it; only the user can resume it.',
    parameters: {
      type: 'object',
      properties: {
        goal_id: { type: 'string', description: 'Exact id returned by get_goal.' },
        revision: { type: 'number', description: 'Exact positive revision returned by get_goal.' },
        action: { type: 'string', enum: GOAL_ACTIONS, description: 'edit/pause/resume/complete/blocked. paused goals reject every lead mutation.' },
        objective: { type: 'string', description: 'Replacement objective; edit only.' },
        max_goal_rounds: { type: 'number', description: 'Replacement positive round cap; edit only.' },
        blocked_reason: { type: 'string', description: 'Concrete persistent blocker; required for blocked.' },
      },
      required: ['goal_id', 'revision', 'action'],
      additionalProperties: false,
    },
    execute: async (args, exec) => {
      const lead = requireLead(exec);
      if (lead.error) return lead.error;
      const goalId = typeof args?.goal_id === 'string' ? args.goal_id : '';
      const revision = args?.revision;
      const action = args?.action;
      if (!goalId.trim() || !Number.isSafeInteger(revision) || revision < 1 || !GOAL_ACTIONS.includes(action)) {
        return fail('WEIYANG_FLOW_INVALID_INPUT', 'update_goal 需要有效的 goal_id、正整数 revision 与允许的 action。');
      }
      if (action === 'edit') {
        const hasObjective = typeof args.objective === 'string' && args.objective.trim().length > 0;
        const hasRounds = args.max_goal_rounds !== undefined;
        if (!hasObjective && !hasRounds) return fail('WEIYANG_FLOW_INVALID_INPUT', 'edit 至少要提供非空 objective 或 max_goal_rounds。');
        if (hasRounds && (!Number.isSafeInteger(args.max_goal_rounds) || args.max_goal_rounds < 1)) {
          return fail('WEIYANG_FLOW_INVALID_INPUT', 'max_goal_rounds 必须是正整数。');
        }
      }
      if (action === 'blocked' && (typeof args.blocked_reason !== 'string' || args.blocked_reason.trim().length === 0)) {
        return fail('WEIYANG_FLOW_INVALID_INPUT', 'blocked 需要非空 blocked_reason。');
      }
      try {
        const current = ctx.goals.get(lead.agent);
        if (current === undefined) return fail('WEIYANG_FLOW_GOAL_NOT_FOUND', '当前会话没有可更新的长期目标；先用 get_goal 读取。');
        if (current.phase === 'paused') {
          return fail('WEIYANG_FLOW_USER_PAUSED', '该目标处于 paused（暂停）状态，属于用户保留的否决。lead 不得编辑、恢复、完成、阻塞或覆盖；请等待用户通过 /goal resume 或界面恢复。');
        }
        if (action === 'blocked' && current.roundsStarted < config.blockedAfter) {
          return fail('WEIYANG_FLOW_BLOCK_THRESHOLD', `blocked 至少需要 ${config.blockedAfter} 个已开始的连续轮次；当前为 ${current.roundsStarted}。`);
        }
        const ref = { id: goalId, revision };
        let goal;
        if (action === 'edit') {
          goal = ctx.goals.edit(lead.agent, ref, {
            ...(typeof args.objective === 'string' && args.objective.trim().length > 0 ? { objective: args.objective } : {}),
            ...(args.max_goal_rounds === undefined ? {} : { maxGoalRounds: args.max_goal_rounds }),
          });
        } else if (action === 'pause') {
          goal = ctx.goals.pause(lead.agent, ref);
        } else if (action === 'resume') {
          if (current.phase !== 'active' && current.phase !== 'blocked') {
            return fail('WEIYANG_FLOW_RESUME_NOT_ALLOWED', `当前目标 phase=${current.phase}；lead 仅可重新武装 active 但未 armed 或 blocked 的目标。`);
          }
          goal = ctx.goals.resume(lead.agent, ref);
        } else if (action === 'complete') {
          goal = ctx.goals.complete(lead.agent, ref);
        } else {
          goal = ctx.goals.block(lead.agent, ref, { code: 'model-reported', message: args.blocked_reason.trim() });
        }
        const note = action === 'pause'
          ? '目标已暂停；此后该 paused 目标只能由用户恢复。'
          : action === 'complete'
            ? '目标已标记完成；请向用户简要报告结果与未竟边界。'
            : action === 'blocked'
              ? '目标已标记 blocked；请向用户简要报告持续阻断条件与下一步。'
              : '目标已更新。';
        return ok(`${note}\n${jsonText(goal)}`, { goal });
      } catch (error) {
        return errorResult(error, 'update_goal 失败');
      }
    },
  });

  registerTool({
    name: 'schedule_create',
    description: 'Create a Host scheduled task on the top-level lead\'s own authority. Only tasks involving this lead session are visible or editable through Weiyang; active lead-owned tasks are capped per session. User instructions always override; report every creation or change.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short action-and-object task title (at most 120 characters).' },
        prompt: { type: 'string', description: 'Instruction delivered at each occurrence.' },
        rrule: { type: 'string', description: RRULE_HELP },
        target: TARGET_CHOICES_SCHEMA,
      },
      required: ['title', 'prompt', 'rrule', 'target'],
      additionalProperties: false,
    },
    execute: async (args, exec) => {
      const lead = requireLead(exec);
      if (lead.error) return lead.error;
      if (typeof args?.title !== 'string' || !args.title.trim() || typeof args.prompt !== 'string' || !args.prompt.trim() || typeof args.rrule !== 'string' || !args.rrule.trim() || !TARGET_CHOICES.includes(args.target)) {
        return fail('WEIYANG_FLOW_INVALID_INPUT', 'schedule_create 需要非空 title、prompt、rrule 与有效 target。');
      }
      try {
        const catalogue = await ctx.schedule.catalog();
        const ownedActive = catalogue.filter((task) => taskOwnedBy(task, lead.agent.session.id) && task.status === 'active').length;
        if (ownedActive >= config.maxActive) {
          return fail('WEIYANG_FLOW_SCHEDULE_LIMIT', `本会话已有 ${ownedActive} 个 active 日程，达到上限 ${config.maxActive}；先完成、暂停或删除一个，或征得用户明确同意后由用户管理。`);
        }
        const task = await ctx.schedule.create({
          title: args.title,
          prompt: args.prompt,
          timing: { kind: 'rrule', rrule: args.rrule },
          target: resolveTarget(lead.agent, args.target),
        }, lead.agent.session.id, exec.signal);
        const view = safeTask(task);
        return ok(`已创建由本 lead 会话参与管理的日程；用户可在日程页面暂停、修改或删除。\n${jsonText(view)}`, { task: view });
      } catch (error) {
        return errorResult(error, 'schedule_create 失败');
      }
    },
  });

  registerTool({
    name: 'schedule_list',
    description: 'List only scheduled tasks involving this lead session, newest state included. User-created or other-session tasks are intentionally excluded from lead view. Active tasks come first.',
    parameters: {
      type: 'object',
      properties: {
        active: { type: 'boolean', description: 'true for active only; false for paused and ended only; omit for all owned tasks.' },
        limit: { type: 'integer', description: 'Page size 1–500; defaults to 100.' },
        offset: { type: 'integer', description: 'Items to skip; defaults to 0.' },
      },
      additionalProperties: false,
    },
    isConcurrencySafe: () => true,
    execute: async (args = {}, exec) => {
      const lead = requireLead(exec);
      if (lead.error) return lead.error;
      const limit = args.limit ?? 100;
      const offset = args.offset ?? 0;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500 || !Number.isSafeInteger(offset) || offset < 0) {
        return fail('WEIYANG_FLOW_INVALID_INPUT', 'schedule_list 需要 limit 为 1–500 的整数、offset 为非负整数。');
      }
      try {
        let tasks = (await ctx.schedule.catalog()).filter((task) => taskOwnedBy(task, lead.agent.session.id));
        if (typeof args.active === 'boolean') tasks = tasks.filter((task) => (task.status === 'active') === args.active);
        const rank = { active: 0, paused: 1, ended: 2 };
        tasks.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || String(a.scheduledAt ?? '').localeCompare(String(b.scheduledAt ?? '')));
        const page = tasks.slice(offset, offset + limit).map(safeTask);
        const value = { items: page, shown: page.length, total: tasks.length, limit, offset };
        return ok(jsonText(value), value);
      } catch (error) {
        return errorResult(error, 'schedule_list 失败');
      }
    },
  });

  registerTool({
    name: 'schedule_view',
    description: 'View one scheduled task by id only when it involves this lead session. Unknown and non-owned tasks are reported the same way.',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Task id.' } },
      required: ['id'],
      additionalProperties: false,
    },
    isConcurrencySafe: () => true,
    execute: async (args, exec) => {
      const lead = requireLead(exec);
      if (lead.error) return lead.error;
      if (typeof args?.id !== 'string' || !args.id.trim()) return fail('WEIYANG_FLOW_INVALID_INPUT', 'schedule_view 需要非空 id。');
      try {
        const result = await ctx.schedule.view({ id: args.id });
        if (!result || !result.kind || !taskOwnedBy(result, lead.agent.session.id)) {
          return fail('schedule_not_found', '任务不存在或不属于当前 lead 会话；不可查看或修改。');
        }
        const view = safeTask(result);
        return ok(jsonText(view), { task: view });
      } catch (error) {
        return errorResult(error, 'schedule_view 失败');
      }
    },
  });

  registerTool({
    name: 'schedule_edit',
    description: 'Update, pause, resume, or delete one scheduled task involving this lead session. expectedUpdatedAt is mandatory for update/delete so a concurrent user change is never overwritten. Does not retract an already queued delivery.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Task id.' },
        action: { type: 'string', enum: ['update', 'delete'], description: 'update applies provided fields; delete removes the task.' },
        title: { type: 'string', description: 'New short title.' },
        prompt: { type: 'string', description: 'New instruction delivered at each occurrence.' },
        rrule: { type: 'string', description: RRULE_HELP },
        target: TARGET_CHOICES_SCHEMA,
        active: { type: 'boolean', description: 'false pauses; true resumes only when a future occurrence exists (supply rrule if exhausted).' },
        expectedUpdatedAt: { type: 'string', description: 'REQUIRED for update/delete: updatedAt from the latest schedule_view/list result. A mismatch returns schedule_conflict.' },
      },
      required: ['id', 'action', 'expectedUpdatedAt'],
      additionalProperties: false,
    },
    execute: async (args, exec) => {
      const lead = requireLead(exec);
      if (lead.error) return lead.error;
      if (typeof args?.id !== 'string' || !args.id.trim() || !['update', 'delete'].includes(args.action) || typeof args.expectedUpdatedAt !== 'string' || !args.expectedUpdatedAt.trim()) {
        return fail('WEIYANG_FLOW_INVALID_INPUT', 'schedule_edit 需要非空 id、有效 action 与非空 expectedUpdatedAt（从最新读取结果获得）。');
      }
      try {
        const current = await ctx.schedule.view({ id: args.id });
        if (!current || !current.kind || !taskOwnedBy(current, lead.agent.session.id)) {
          return fail('schedule_not_found', '任务不存在或不属于当前 lead 会话；不可查看或修改。');
        }
        const expected = { expectedUpdatedAt: args.expectedUpdatedAt };
        let request;
        if (args.action === 'delete') {
          if (SCHEDULE_PATCH_FIELDS.some((field) => args[field] !== undefined)) {
            return fail('WEIYANG_FLOW_INVALID_INPUT', 'delete 只接受 id、action 与 expectedUpdatedAt。');
          }
          request = { id: args.id, action: 'delete', ...expected };
        } else {
          const patch = {
            ...(args.title === undefined ? {} : { title: args.title }),
            ...(args.prompt === undefined ? {} : { prompt: args.prompt }),
            ...(args.rrule === undefined ? {} : { timing: { kind: 'rrule', rrule: args.rrule } }),
            ...(args.target === undefined ? {} : { target: resolveTarget(lead.agent, args.target) }),
            ...(args.active === undefined ? {} : { active: args.active }),
          };
          if (Object.keys(patch).length === 0) return fail('WEIYANG_FLOW_INVALID_INPUT', 'update 至少需要一个要修改的字段。');
          if (args.active === true && current.status !== 'active') {
            const catalogue = await ctx.schedule.catalog();
            const ownedActive = catalogue.filter((task) => taskOwnedBy(task, lead.agent.session.id) && task.status === 'active').length;
            if (ownedActive >= config.maxActive) {
              return fail('WEIYANG_FLOW_SCHEDULE_LIMIT', `恢复会超过本会话 active 日程上限 ${config.maxActive}；先暂停或删除另一个，或请用户处理。`);
            }
          }
          request = { id: args.id, action: 'update', patch, ...expected };
        }
        const result = await ctx.schedule.edit(request, lead.agent.session.id, exec.signal);
        if (result && result.kind) {
          const view = safeTask(result);
          return ok(`日程已更新；用户可在日程页面继续管理。\n${jsonText(view)}`, { task: view });
        }
        if (result?.deleted === true) return ok(`日程已删除；已投递的排队消息不会撤回。\n${jsonText(result)}`, result);
        if (result?.code === 'schedule_conflict') {
          return fail('schedule_conflict', '日程在读取后被改动；未覆盖。请重新 schedule_view，并把最新冲突交给用户决定。', result);
        }
        if (result?.code === 'schedule_not_found') {
          return fail('schedule_not_found', '任务已不存在。', result);
        }
        return ok(jsonText(result), result);
      } catch (error) {
        return errorResult(error, 'schedule_edit 失败');
      }
    },
  });

  return () => {
    for (let index = disposers.length - 1; index >= 0; index -= 1) {
      try { disposers[index](); } catch { /* continue cleanup */ }
    }
  };
}
