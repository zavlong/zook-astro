import { useQuery } from '@tanstack/react-query';
import { authApi, type MeResponse } from './authApi';

export const SESSION_QUERY_KEY = ['auth', 'me'] as const;

export function useSession() {
  const query = useQuery<MeResponse | null>({
    queryKey: SESSION_QUERY_KEY,
    queryFn: () => authApi.getMeOptional(),
    staleTime: 60_000,
    retry: false,
  });

  return {
    user: query.data?.user ?? null,
    claims: query.data?.claims ?? null,
    isAuthenticated: Boolean(query.data?.user?.id),
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}
