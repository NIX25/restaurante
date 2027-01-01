import { describe, expect, it } from 'vitest';
import { displayIdentity, toIdentity, USERNAME_DOMAIN } from '../../src/auth/identity';
import { resolveRoute } from '../../src/data/routes';

describe('usuario o correo', () => {
  it('un usuario se vuelve un correo interno en un dominio que no existe', () => {
    expect(toIdentity('  Ana.Lopez ')).toEqual({
      ok: true,
      email: `ana.lopez@${USERNAME_DOMAIN}`,
      kind: 'username',
    });
    expect(USERNAME_DOMAIN.endsWith('.invalid')).toBe(true);
  });

  it('un correo queda tal cual, en minúsculas', () => {
    expect(toIdentity('Kevin@Gmail.com')).toEqual({
      ok: true,
      email: 'kevin@gmail.com',
      kind: 'email',
    });
  });

  it('rechaza usuarios con espacios, tildes, muy cortos y correos mal escritos', () => {
    for (const bad of ['ana lopez', 'josé', 'ab', 'a'.repeat(31), '-ana', 'ana@', 'ana@gmail']) {
      expect(toIdentity(bad).ok).toBe(false);
    }
  });

  it('se muestra el usuario sin el dominio interno', () => {
    expect(displayIdentity(`ana@${USERNAME_DOMAIN}`)).toBe('ana');
    expect(displayIdentity('kevin@gmail.com')).toBe('kevin@gmail.com');
  });
});

describe('estado de la jornada', () => {
  it('tiene su ruta', () => {
    expect(resolveRoute('GET', '/api/core/cash-closures/status', undefined)?.rpc).toBe(
      'shift_status',
    );
  });
});
