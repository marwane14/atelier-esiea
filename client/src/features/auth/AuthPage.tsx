import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AVATAR_COLORS, DEFAULT_AVATAR_COLOR } from '@atelier/shared';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { MemberAvatar } from '@/components/ui/avatar';
import { cn, computeInitials } from '@/lib/utils';

type AuthMode = 'login' | 'register';

export function AuthPage({ defaultMode = 'login' }: { defaultMode?: AuthMode }) {
  const { authConfig, login, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTarget = searchParams.get('redirect') || '/';

  const [mode, setMode] = useState<AuthMode>(defaultMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [initials, setInitials] = useState('');
  const [initialsTouched, setInitialsTouched] = useState(false);
  const [avatarColor, setAvatarColor] = useState<string>(DEFAULT_AVATAR_COLOR);
  const [signupCode, setSignupCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const previewInitials = initials.trim()
    ? initials.trim().toUpperCase().slice(0, 2)
    : computeInitials(displayName || 'A');

  const handleDisplayNameChange = (value: string) => {
    setDisplayName(value);
    if (!initialsTouched) {
      setInitials(computeInitials(value));
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        await register({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
          avatarColor,
          initials: previewInitials,
          signupCode: authConfig.signupCodeRequired ? signupCode.trim() : undefined,
        });
      }
      navigate(redirectTarget.startsWith('/') ? redirectTarget : '/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-[440px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-surface text-sm font-semibold text-ink shadow-xs">
            {authConfig.appName.slice(0, 1).toUpperCase()}
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">{authConfig.appName}</h1>
          <p className="mt-1 text-sm text-ink-secondary">{authConfig.tagline}</p>
        </div>

        <Card>
          <CardHeader className="pb-4">
            <div className="mb-2 grid grid-cols-2 rounded-md border border-line bg-subtle p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={cn(
                  'rounded-[5px] py-1.5 text-sm font-medium transition-colors',
                  mode === 'login'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-secondary hover:text-ink'
                )}
              >
                Connexion
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={cn(
                  'rounded-[5px] py-1.5 text-sm font-medium transition-colors',
                  mode === 'register'
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-secondary hover:text-ink'
                )}
              >
                Créer un compte
              </button>
            </div>
            <CardTitle className="sr-only">
              {mode === 'login' ? 'Connexion' : 'Créer un compte'}
            </CardTitle>
            <CardDescription className="text-center text-xs">
              {mode === 'login'
                ? 'Connectez-vous pour rejoindre votre espace projet.'
                : 'Configurez votre profil membre pour être identifié par votre équipe.'}
            </CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div className="flex items-center gap-4 rounded-md border border-line bg-canvas p-3">
                    <MemberAvatar
                      initials={previewInitials}
                      color={avatarColor}
                      name={displayName || 'Aperçu'}
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">
                        {displayName.trim() || 'Votre prénom / pseudo'}
                      </p>
                      <p className="text-xs text-ink-muted">
                        Visible dans la présence, les tâches et les post-its.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <label htmlFor="displayName" className="text-xs font-medium text-ink-secondary">
                        Prénom ou pseudo
                      </label>
                      <Input
                        id="displayName"
                        value={displayName}
                        onChange={(e) => handleDisplayNameChange(e.target.value)}
                        placeholder="Ex. Camille"
                        required
                        minLength={2}
                        maxLength={40}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="initials" className="text-xs font-medium text-ink-secondary">
                        Initiales
                      </label>
                      <Input
                        id="initials"
                        value={initials}
                        onChange={(e) => {
                          setInitialsTouched(true);
                          setInitials(e.target.value.toUpperCase().slice(0, 2));
                        }}
                        placeholder="CA"
                        maxLength={2}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-ink-secondary">
                      Couleur d’avatar
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {AVATAR_COLORS.map((color) => {
                        const selected = avatarColor === color.hex;
                        return (
                          <button
                            key={color.id}
                            type="button"
                            title={color.label}
                            onClick={() => setAvatarColor(color.hex)}
                            className={cn(
                              'h-7 w-7 rounded-full border-2 transition-transform',
                              selected
                                ? 'scale-110 border-stone-900 ring-2 ring-stone-200'
                                : 'border-transparent hover:scale-105'
                            )}
                            style={{ backgroundColor: color.hex }}
                            aria-label={`Choisir la couleur ${color.label}`}
                          />
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <label htmlFor="email" className="text-xs font-medium text-ink-secondary">
                  Adresse email
                </label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="camille@esiea.fr"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="password" className="text-xs font-medium text-ink-secondary">
                  Mot de passe
                </label>
                <Input
                  id="password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? '8 caractères minimum' : 'Votre mot de passe'}
                  required
                  minLength={mode === 'register' ? 8 : 1}
                />
              </div>

              {mode === 'register' && authConfig.signupCodeRequired && (
                <div className="space-y-1.5">
                  <label htmlFor="signupCode" className="text-xs font-medium text-ink-secondary">
                    Code d’accès équipe
                  </label>
                  <Input
                    id="signupCode"
                    value={signupCode}
                    onChange={(e) => setSignupCode(e.target.value)}
                    placeholder="Demandé par l'administrateur du serveur"
                    required
                  />
                </div>
              )}

              {error && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {error}
                </div>
              )}

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting
                  ? 'Chargement…'
                  : mode === 'login'
                    ? 'Se connecter'
                    : 'Créer mon compte'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-xs text-ink-muted">
          Zéro IA intégrée — espace 100 % auto-hébergé pour votre équipe.
        </p>
      </div>
    </div>
  );
}
