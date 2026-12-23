import { isOk, type Answer, type Person } from './api.ts';

interface Props {
  readonly answer: Answer | null;
  readonly gate: string | null;
  readonly person: Person;
}

function codeOf({ body }: Answer): string {
  return typeof body === 'object' && body !== null && 'code' in body ? String(body.code) : '';
}

function explain(answer: Answer, gate: string | null, person: Person): string {
  if (isOk(answer)) return `The gate is open to this account, and the ${person.name} has the permission.`;
  const code = codeOf(answer);
  if (code === 'UNAUTHENTICATED') return 'There is no session, so the guard stops before it looks at any role.';
  if (code !== 'MISSING_PERMISSIONS') return 'The guard let this request through, but the app could not complete it.';
  if (gate === 'off')
    return 'The Invoices feature is off. That blocks everyone, including administrators. No role changed.';
  if (gate === 'internal' && person.key !== 'admin') {
    return 'The Invoices feature is internal. Only a System Admin gets through, whatever the role allows.';
  }
  return `The feature is on, but the ${person.name} role does not include this action.`;
}

function titleOf(answer: Answer): string {
  if (isOk(answer)) return 'Allowed';
  return answer.status === 401 || answer.status === 403 ? 'Denied' : 'Not completed';
}

export function Verdict({ answer, gate, person }: Props) {
  const isAllowed = answer !== null && isOk(answer);
  return (
    <section className={`panel verdict ${answer ? (isAllowed ? 'allowed' : 'refused') : ''}`} aria-live="polite">
      <div className="scene">
        <img src={`/gate-${isAllowed ? 'open' : 'closed'}.png`} alt="" width="520" height="300" />
      </div>
      {answer ? (
        <div className="reply">
          <h2>{titleOf(answer)}</h2>
          <p>{explain(answer, gate, person)}</p>
          <p className="request">
            <span>
              {answer.method} {answer.path}
            </span>
            <span>{answer.status}</span>
          </p>
          <pre tabIndex={0} aria-label="Response body">
            {JSON.stringify(answer.body, null, 2)}
          </pre>
        </div>
      ) : (
        <div className="reply">
          <h2>Waiting for an answer</h2>
        </div>
      )}
    </section>
  );
}
