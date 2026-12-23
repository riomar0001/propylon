export const BACKENDS = [
  { key: 'express', name: 'Express', port: 4001 },
  { key: 'fastify', name: 'Fastify', port: 4002 },
  { key: 'hono', name: 'Hono', port: 4003 },
  { key: 'next', name: 'Next.js', port: 4004 },
  { key: 'nest', name: 'NestJS', port: 4005 },
] as const;

export type BackendKey = (typeof BACKENDS)[number]['key'];

export function portOf(key: BackendKey): number {
  return BACKENDS.find((backend) => backend.key === key)!.port;
}
