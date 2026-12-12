// Proxy、活動、系統三個分頁。
import { Stack, Row, Text, Badge, Card, Collapsible, KeyValue, Callout, EmptyState, RelativeTime, Spinner, Separator } from 'orca';
import { fill } from './i18n.mjs';
import { Ask, Run } from './ui.tsx';

export function Proxy({ t, p }: any) {
  return (
    <Stack gap="sm">
      {!p.enabled ? <Text muted>{t.proxyOff}</Text> : null}
      {p.error ? <Callout tone="danger" title={t.proxyProblem}><Text size="sm">{p.error}</Text></Callout> : null}
      {p.certs.length ? (
        <Card title={t.domains}>
          <Stack gap="xs">
            {p.certs.map((c: any) => (
              <Row key={c.host} justify="between" gap="sm">
                <Text size="sm" truncate>{c.host}</Text>
                {c.error ? <Badge tone="danger">{t.fail}</Badge> : c.daysLeft !== null ? <Badge tone={c.daysLeft < 14 ? 'warning' : 'success'}>{fill(t.daysLeft, { n: c.daysLeft })}</Badge> : null}
              </Row>
            ))}
          </Stack>
        </Card>
      ) : null}
      {p.listeners.length ? <KeyValue label={t.listeners} items={p.listeners.map((l: any) => ({ label: l.port, value: l.listening ? t.listening : l.error || t.notListening }))} /> : null}
      <Text weight="semibold">{t.routes}</Text>
      {p.routes.length ? p.routes.map((r: any) => (
        <Row key={r.key} justify="between" gap="sm">
          <Text size="sm" truncate>{`${r.from} → ${r.key}${r.port ? ` :${r.port}` : ''}`}</Text>
          <Badge tone={r.up ? 'success' : 'neutral'}>{r.up ? t.running : t.stopped}</Badge>
        </Row>
      )) : <Text muted>{t.noRoutes}</Text>}
      <Row gap="sm" wrap>
        <Ask t={t} action="addRoute" label="aAddRoute" />
        <Ask t={t} action="addDomain" label="aAddDomain" />
        {p.enabled ? <Ask t={t} action="renew" label="aRenew" /> : null}
        <Ask t={t} action="tls" label="aTls" />
        <Ask t={t} action="localCa" label="aLocalCa" />
      </Row>
    </Stack>
  );
}

export function Activity({ t, d }: any) {
  if (!d) return <Spinner label={t.loading} />;
  return (
    <Stack gap="sm">
      <Text weight="semibold">{t.notices}</Text>
      {d.notices.length ? d.notices.map((n: any) => (
        <Stack key={`${n.at}-${n.key}`} gap="xs">
          <Row justify="between" gap="sm"><Text size="sm">{n.title}</Text><Text size="xs" muted><RelativeTime at={n.at} /></Text></Row>
          {n.body ? <Text size="xs" muted>{n.body}</Text> : null}
          <Row><Ask t={t} action="investigate" name={n.title} label="aInvestigate" /></Row>
        </Stack>
      )) : <Text size="sm" muted>{t.noNotices}</Text>}
      <Separator />
      <Text weight="semibold">{t.audit}</Text>
      {d.audit.length ? d.audit.map((a: any, i: number) => (
        <Stack key={`${a.at}-${i}`} gap="xs">
          <Row justify="between" gap="sm"><Text size="sm" truncate tone={a.ok ? 'neutral' : 'danger'}>{`${a.action} ${a.target}`}</Text><Text size="xs" muted><RelativeTime at={a.at} /></Text></Row>
          <Text size="xs" muted>{`${a.actor} · ${a.ok ? t.ok : t.fail}`}</Text>
          {a.ok ? null : <Row><Ask t={t} action="investigate" name={`${a.action} ${a.target}`} label="aInvestigate" /></Row>}
        </Stack>
      )) : <Text size="sm" muted>{t.noAudit}</Text>}
    </Stack>
  );
}

function Toggle({ t, title, on, action }: any) {
  return (
    <Row justify="between" align="center" gap="sm">
      <Text size="sm">{`${title}：${on ? t.on : t.off}`}</Text>
      <Ask t={t} action={`${action}${on ? 'Off' : 'On'}`} label={on ? 'aTurnOff' : 'aTurnOn'} />
    </Row>
  );
}

export function System({ t, d }: any) {
  if (!d) return <Spinner label={t.loading} />;
  return (
    <Stack gap="sm">
      <KeyValue items={[{ label: t.version, value: d.version }, ...(d.latest ? [{ label: t.latest, value: d.latest }] : [])]} />
      <Row gap="sm" wrap>
        <Run t={t} action="checkUpdate" label="aCheckUpdate" />
        {d.latest ? <Ask t={t} action="update" label="aUpdate" /> : null}
      </Row>
      <Separator />
      <Toggle t={t} title={t.autoStart} on={d.autoStart} action="autoStart" />
      <Toggle t={t} title={t.restore} on={d.restore} action="restore" />
      {d.ai === null ? null : <Toggle t={t} title={t.ai} on={d.ai} action="ai" />}
      <Separator />
      <Text weight="semibold">{t.engine}</Text>
      {d.machine ? (
        <Row justify="between" align="center" gap="sm">
          <Text size="sm">{`${d.machine.engine} · ${d.machine.running ? t.running : t.stopped} · ${fill(t.containers, { n: d.machine.containers })}`}</Text>
          {d.machine.running ? null : <Ask t={t} action="engineStart" label="aEngineStart" />}
        </Row>
      ) : <Text size="sm" muted>{t.noEngine}</Text>}
      {d.machine?.error ? <Text size="xs" tone="danger">{d.machine.error}</Text> : null}
      <Separator />
      <Collapsible title={`${t.repos} · ${t.wtInit}`}>
        <Stack gap="xs">
          {d.repos.length ? d.repos.map((r: any) => (
            <Row key={r.name} justify="between" align="center" gap="sm">
              <Text size="sm" truncate>{`${r.name} · ${fill(t.worktrees, { n: r.worktrees })}`}</Text>
              <Row gap="xs">{r.init ? <Badge tone="success">{t.wtInit}</Badge> : null}<Ask t={t} action="wtInit" name={r.name} label="aWtInit" /></Row>
            </Row>
          )) : <EmptyState title={t.repos} />}
          <Row><Ask t={t} action="repoAdd" label="aRepoAdd" /></Row>
        </Stack>
      </Collapsible>
    </Stack>
  );
}
