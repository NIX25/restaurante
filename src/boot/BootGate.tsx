import type { MyBusinessView, SessionView } from '@/contract';
import { applyBusinessTheme, resolveBusinessTheme } from '@/ui';
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Outlet } from 'react-router';
import { ApiError } from '../api/client';
import { useResource } from '../api/use-resource';
import { useAuth } from '../auth/auth-provider';
import { LoginScreen } from '../auth/LoginScreen';
import { BusinessContext, SessionContext, useBusiness } from './contexts';
import { BusinessPicker, RedeemCode } from './entry-screens';
import { Loading, NoRole, Unavailable } from './screens';

/** Los logos viven en public/: en GitHub Pages la app está bajo /<repo>/ (BASE_URL). */
const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

/** Logo del negocio o, si no tiene, su nombre en Fraunces. */
export function BusinessBrand({ className = 'h-20' }: { className?: string }) {
  const { business, logo } = useBusiness();
  return logo ? (
    <img src={asset(logo)} alt={business.name} className={`${className} w-auto`} />
  ) : (
    <span className="font-display text-3xl italic">{business.name}</span>
  );
}

/**
 * Arranque, en este orden: 1) sesión de Supabase (si no hay, entrar); 2) negocio (sin ninguno,
 * canjear código; con varios, elegir); 3) puesto y permisos (`session`), tema y título.
 */
export function SessionGate() {
  const { auth } = useAuth();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void auth.ready().finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, [auth]);
  const userId = useSyncExternalStore(auth.subscribe, auth.userId);

  if (!ready) return <Loading />;
  if (!userId) return <LoginScreen />;
  return <BusinessStep userId={userId} />;
}

function BusinessStep({ userId }: { userId: string }) {
  const { api, auth } = useAuth();
  const chosen = useSyncExternalStore(auth.subscribe, auth.current);
  const list = useResource(`me:${userId}`, (signal) =>
    api.get<MyBusinessView[]>('/api/me/businesses', { signal }),
  );

  // Un negocio elegido que ya no es de esta persona (la desactivaron) se olvida; si solo tiene uno,
  // queda elegido (la cabecera x-business-id lo lleva en cada llamada).
  useEffect(() => {
    if (!list.data) return;
    if (list.data.length === 1 && chosen !== list.data[0]?.id)
      auth.chooseBusiness(list.data[0]?.id ?? null);
    else if (chosen && !list.data.some((b) => b.id === chosen)) auth.chooseBusiness(null);
  }, [list.data, chosen, auth]);

  if (list.error) return <Unavailable onRetry={list.reload} />;
  if (!list.data) return <Loading />;
  if (list.data.length === 0) return <RedeemCode onDone={list.reload} />;
  const only = list.data.length === 1 ? list.data[0] : undefined;
  const businessId = only?.id ?? list.data.find((b) => b.id === chosen)?.id;
  if (!businessId) return <BusinessPicker businesses={list.data} />;
  return <StaffStep key={businessId} businessId={businessId} onLeft={list.reload} />;
}

function StaffStep({ businessId, onLeft }: { businessId: string; onLeft: () => void }) {
  const { api, auth } = useAuth();
  const { data, error, reload } = useResource(`session:${businessId}`, (signal) =>
    api.get<SessionView>('/api/session', { signal }),
  );
  const business = useMemo(
    () =>
      data
        ? { business: data.business, logo: resolveBusinessTheme(data.business.theme).logo }
        : null,
    [data],
  );

  useLayoutEffect(() => {
    if (!data) return;
    applyBusinessTheme(data.business.theme);
    document.title = data.business.name;
  }, [data]);

  if (
    error instanceof ApiError &&
    (error.code === 'not_staff' || error.code === 'business_required')
  ) {
    return (
      <NoRole
        onSignOut={() => {
          auth.chooseBusiness(null);
          onLeft();
        }}
      />
    );
  }
  if (error instanceof ApiError && error.status === 401) {
    void auth.signOut();
    return <Loading />;
  }
  if (error) return <Unavailable onRetry={reload} />;
  if (!data || !business) return <Loading />;
  return (
    <BusinessContext value={business}>
      <SessionContext value={data}>
        <Outlet />
      </SessionContext>
    </BusinessContext>
  );
}
