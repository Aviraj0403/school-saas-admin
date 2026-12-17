import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authService, LoginResponse } from '@/services/auth.service';
import { MeContext, useAuthStore } from '@/store/useAuthStore';
import { useTenantStore } from '@/store/useTenantStore';

/**
 * Login = authenticate, then ask the server who we are BEFORE flipping
 * `isAuthenticated` to true so the sidebar, modules, and permissions are
 * immediately available on the very first dashboard frame (no late pop-in).
 */
export function useLogin() {
  const { setAuthData, setTenant, setContext } = useAuthStore();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (credentials: {
      email: string;
      password: string;
      type?: string;
      schoolCode?: string;
    }): Promise<{ data: LoginResponse; me: MeContext | null }> => {
      const data = await authService.login(credentials);
      if (typeof window !== 'undefined') {
        localStorage.setItem('auth_token', data.accessToken);
        if (data.refreshToken) {
          localStorage.setItem('refresh_token', data.refreshToken);
        }
      }
      let me: MeContext | null = null;
      try {
        me = await authService.getMe();
      } catch {
        me = null;
      }
      return { data, me };
    },
    onSuccess: ({ data, me }) => {
      setAuthData(data);

      if (me) {
        setContext(me);
        const tenantKey = me.tenant?.id ?? (data.user.isSuperAdmin ? 'superadmin' : 'none');
        queryClient.setQueryData(['auth', 'me', tenantKey], me);
      } else {
        // /me failed: fall back to the public tenant record resolved from the subdomain
        const resolved = useTenantStore.getState().tenant;
        if (data.user.tenantId) {
          setTenant({
            id: data.user.tenantId,
            name: resolved?.id === data.user.tenantId ? resolved.name : 'Your School',
            activeModules:
              resolved?.id === data.user.tenantId ? (resolved.activeModules ?? []) : [],
            projectCode: resolved?.projectCode,
            subdomain: resolved?.subdomain,
            theme: resolved?.theme ?? undefined,
          });
        }
      }

      if (!data.user.tenantId && data.user.isSuperAdmin && !useAuthStore.getState().activeTenant) {
        setTenant({ id: 'superadmin', name: 'Platform SuperAdmin', activeModules: [] });
      }
    },
  });
}

export function useGetMe() {
  const { isAuthenticated, activeTenant } = useAuthStore();
  return useQuery({
    queryKey: ['auth', 'me', activeTenant?.id ?? 'none'],
    queryFn: authService.getMe,
    enabled: isAuthenticated,
    staleTime: 5 * 60 * 1000,
  });
}
