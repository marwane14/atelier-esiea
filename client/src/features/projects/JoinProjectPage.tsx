import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { ProjectDetail } from '@atelier/shared';
import { useAuth } from '@/contexts/AuthContext';
import { apiRequest } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function JoinProjectPage() {
  const { code } = useParams<{ code: string }>();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;

    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/join/${code ?? ''}`)}`, {
        replace: true,
      });
      return;
    }

    if (!code) {
      setError("Code d'invitation manquant.");
      return;
    }

    let cancelled = false;
    apiRequest<{ project: ProjectDetail }>('/api/projects/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode: code }),
    })
      .then((res) => {
        if (!cancelled) {
          navigate(`/projects/${res.project.id}`, { replace: true });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Impossible de rejoindre le projet.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [code, loading, navigate, user]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader>
          <CardTitle>{error ? 'Invitation invalide' : 'Connexion au projet…'}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {error ? (
            <>
              <p className="text-sm text-ink-secondary">{error}</p>
              <Button asChild variant="outline">
                <Link to="/">Retour à mes projets</Link>
              </Button>
            </>
          ) : (
            <p className="text-sm text-ink-secondary">
              Vérification du code <span className="font-mono font-medium text-ink">{code}</span>…
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
