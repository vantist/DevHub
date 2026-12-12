// 側欄 panel：以瀏覽為主。啟動、停止、重啟服務與檢查更新由 worker 直接執行（白名單，見 jobs.mjs）；其他按鈕只把指令填進 agent 的輸入框（不送出）。
import { atom, read, set, update, env, plugin, Stack, Row, Text, Button, IconButton, Badge, Card, Tabs, Tab, Collapsible, KeyValue, CodeView, Callout, EmptyState, Spinner, RelativeTime } from 'orca';
import { strings, fill } from './i18n.mjs';
import { notice, send, Ask, Run, jobs, loadJobs } from './ui.tsx';
import { pollPlan } from './jobs.mjs';
import { Proxy, Activity, System } from './tabs.tsx';

const TONE = { running: 'success', starting: 'accent', building: 'accent', stopping: 'accent', partial: 'warning', occupied: 'warning', unhealthy: 'danger', failed: 'danger', stopped: 'neutral' };

const data = atom<any>(null);
const activity = atom<any>(null);
const system = atom<any>(null);
const tab = atom('tab', 'services', { persist: 'plugin' });
const logs = atom<Record<string, string>>({});

async function load() {
  try { set(data, await plugin.request('overview')); } catch (e: any) { set(data, { running: false, error: e.message }); }
  await loadTab(read(tab));
}

/** 活動、系統的資料只在看那一頁時讀。 */
async function loadTab(name: string) {
  const target = name === 'activity' ? activity : name === 'system' ? system : null;
  if (!target) return;
  try { set(target, await plugin.request(name, { locale: env.locale })); } catch (e: any) { set(notice, { ok: false, message: e.message }); }
}

async function showLog(key: string) {
  const r: any = await plugin.request('logs', { key }).catch((e: any) => ({ text: e.message }));
  update(logs, (all) => ({ ...all, [key]: r.text }));
}

export function setup(ctx: any) {
  let timer: any, stopped = false, lastDone = -1, loadedAt = 0, delay = 5000;
  const tick = async () => {
    if (read(ctx.visible)) {
      await loadJobs();
      const list = read(jobs);
      const done = list.filter((j: any) => j.state !== 'running').length;
      const plan = pollPlan({ hasData: !!read(data), running: done < list.length, done, lastDone, sinceLoad: Date.now() - loadedAt });
      lastDone = done;
      if (plan.loadServices) { loadedAt = Date.now(); await load(); }
      delay = plan.delay;
    }
    if (!stopped) timer = setTimeout(tick, delay);
  };
  tick();
  return () => { stopped = true; clearTimeout(timer); };
}

/** 直接執行中的動作與結果：進行中轉圈、成功短暫顯示、失敗顯示原因直到關掉。 */
function Jobs({ t }: any) {
  const list = read(jobs);
  if (!list.length) return null;
  const title = (j: any) => `${t[j.action === 'checkUpdate' ? 'aCheckUpdate' : `a${j.action[0].toUpperCase()}${j.action.slice(1)}`]}${j.name ? ` ${j.name}` : ''}`;
  return (
    <Stack gap="xs">
      {list.map((j: any) => (
        <Callout key={j.id} tone={j.state === 'running' ? 'accent' : j.state === 'ok' ? 'success' : 'danger'} title={title(j)}>
          {j.state === 'running' ? <Spinner label={t.working} /> : null}
          {j.state === 'failed' ? <CodeView code={j.output} maxHeight="sm" wrap /> : null}
          {j.state === 'ok' && j.result ? <Text size="sm">{fill(j.result.skipped ? t.cloneNote : j.result.updateAvailable ? t.hasNew : t.upToDate, { v: j.result.remote, l: j.result.local })}</Text> : null}
          {j.state === 'running' ? null : <Row><Button size="xs" variant="ghost" onPress={async () => { await plugin.request('dismiss', { id: j.id }).catch(() => null); loadJobs(); }}>{t.dismiss}</Button></Row>}
        </Callout>
      ))}
    </Stack>
  );
}

function Attention({ t, items }: any) {
  if (!items.length) return null;
  return (
    <Stack gap="sm">
      <Text weight="semibold">{`${t.attention} ${items.length}`}</Text>
      {items.map((a: any) => a.type === 'service' ? (
        <Callout key={a.key} tone="danger" title={`${a.key}：${t[a.state] ?? a.state}`}>
          {a.error ? <Text size="sm">{a.error}</Text> : null}
          <Row gap="sm" wrap>
            <Ask t={t} action="debug" name={a.key} label="aDebug" />
            <Run t={t} action="restart" name={a.key} label="aRestart" />
          </Row>
        </Callout>
      ) : a.type === 'proxy' ? (
        <Callout key={a.type} tone="danger" title={t.proxyProblem}>
          <Text size="sm">{a.error}</Text>
          <Row><Ask t={t} action="investigate" name={t.proxyProblem} label="aInvestigate" /></Row>
        </Callout>
      ) : (
        <Callout key={a.type} tone="warning" title={a.type === 'update' ? fill(t.newVersion, { v: a.version }) : t.needRestart}>
          <Row><Ask t={t} action={a.type === 'update' ? 'update' : 'restartServer'} label="aUpdate" /></Row>
        </Callout>
      ))}
    </Stack>
  );
}

function Service({ t, s }: any) {
  const facts = [
    s.url && { label: t.url, value: s.url },
    s.branch && { label: t.worktree, value: s.branch },
    s.deps.length && { label: t.deps, value: s.deps.join(', ') },
    s.health && { label: t.health, value: s.health },
    s.claim && { label: t.claim, value: s.claim.reason },
  ].filter(Boolean);
  const log = read(logs)[s.key];
  return (
    <Collapsible title={`${s.key}${s.port ? ` :${s.port}` : ''}`} description={[t[s.state] ?? s.state, s.branch].filter(Boolean).join(' · ')}>
      <Stack gap="sm">
        <Row gap="sm" wrap>
          <Badge tone={TONE[s.state] ?? 'neutral'}>{t[s.state] ?? s.state}</Badge>
          {s.claim ? <Badge tone="warning">{t.claim}</Badge> : null}
          {s.nextRestartAt ? <Text size="sm" muted>{t.schedule} <RelativeTime at={s.nextRestartAt} /></Text> : null}
        </Row>
        {facts.length ? <KeyValue items={facts} /> : null}
        {s.env ? <CodeView label={t.env} code={s.env} maxHeight="sm" /> : null}
        {log === undefined ? <Row><Button size="xs" variant="ghost" onPress={() => showLog(s.key)}>{t.showLog}</Button></Row> : <CodeView label={t.log} code={log} maxHeight="md" wrap />}
        <Row gap="sm" wrap>
          {s.up ? <Run t={t} action="restart" name={s.key} label="aRestart" /> : <Run t={t} action="start" name={s.key} label="aStart" />}
          {s.up ? <Run t={t} action="stop" name={s.key} label="aStop" /> : null}
          {s.rebuild ? <Ask t={t} action="rebuild" name={s.key} label="aRebuild" /> : null}
          {s.kind === 'process' ? <Ask t={t} action="switch" name={s.key} label="aSwitch" /> : null}
          {s.claim ? <Ask t={t} action="release" name={s.key} label="aRelease" /> : <Ask t={t} action="claim" name={s.key} label="aClaim" />}
          <Ask t={t} action="edit" name={s.key} label="aEdit" />
          <Ask t={t} action="debug" name={s.key} label="aDebug" />
        </Row>
      </Stack>
    </Collapsible>
  );
}

function Group({ t, g, kind }: any) {
  return (
    <Card title={g.name} description={`${g.running}/${g.total} ${t.running}`}>
      <Stack gap="sm">
        <Row gap="xs" wrap>{g.members.map((m: any) => <Badge key={m.key} tone={TONE[m.state] ?? 'neutral'}>{m.key}</Badge>)}</Row>
        <Row gap="sm" wrap>
          <Ask t={t} action={`${kind}Start`} name={g.name} label="aStackStart" />
          <Ask t={t} action={`${kind}Stop`} name={g.name} label="aStackStop" />
          {kind === 'stack' ? <Ask t={t} action="stackEdit" name={g.name} label="aStackEdit" /> : null}
        </Row>
      </Stack>
    </Card>
  );
}

export default function Panel() {
  const t = strings(env.locale);
  const d = read(data);
  const said = read(notice);
  if (!d) return <Spinner label={t.loading} />;
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Text weight="semibold">devhub</Text>
        <Row gap="xs">
          <IconButton icon="refresh" label={t.refresh} size="xs" variant="ghost" onPress={load} />
          {d.running ? <Button size="xs" variant="outline" icon="open-external" onPress={() => send('open', {})}>{t.openFull}</Button> : null}
        </Row>
      </Row>
      <Jobs t={t} />
      {said ? <Callout tone={said.ok ? 'success' : 'warning'}><Text size="sm">{said.message}</Text></Callout> : null}
      {!d.running ? (
        <EmptyState title={t.stoppedTitle} description={d.error}>
          <Ask t={t} action="startServer" label="aStartServer" />
        </EmptyState>
      ) : (
        <Stack gap="md">
          <Attention t={t} items={d.attention} />
          <Tabs label="devhub" value={read(tab)} onChange={(v: string) => { set(tab, v); loadTab(v); }}>
            <Tab value="services" label={t.services}>
              {d.services.length ? <Stack gap="xs">{d.services.map((s: any) => <Service key={s.key} t={t} s={s} />)}</Stack> : <EmptyState title={t.noServices} />}
            </Tab>
            <Tab value="stacks" label={t.stacks}>
              <Stack gap="sm">
                {d.stacks.length ? d.stacks.map((g: any) => <Group key={g.name} t={t} g={g} kind="stack" />) : <Text muted>{t.noStacks}</Text>}
                <Row><Ask t={t} action="stackNew" label="aStackNew" /></Row>
                {d.projects.length ? <Text weight="semibold">{t.projects}</Text> : null}
                {d.projects.map((g: any) => <Group key={g.name} t={t} g={g} kind="project" />)}
              </Stack>
            </Tab>
            <Tab value="proxy" label="Proxy"><Proxy t={t} p={d.proxy} /></Tab>
            <Tab value="activity" label={t.activity}><Activity t={t} d={read(activity)} /></Tab>
            <Tab value="system" label={t.system}><System t={t} d={read(system)} /></Tab>
          </Tabs>
        </Stack>
      )}
    </Stack>
  );
}
