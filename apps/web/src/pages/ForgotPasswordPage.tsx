import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router-dom';
import { forgotPasswordRequestSchema } from '@signalbridge/shared';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiClient } from '@/lib/api-client';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setConfirmation(null);

    const parsed = forgotPasswordRequestSchema.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const message = await apiClient.forgotPassword(parsed.data.email);
      setConfirmation(message);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to process request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Reset your password"
      description="Request a password reset token for your SignalBridge account."
    >
      <form
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        className="space-y-4"
        noValidate
      >
        {error !== null && <Alert variant="destructive">{error}</Alert>}
        {confirmation !== null && (
          <Alert variant="success">
            {confirmation}
            <p className="mt-1 text-xs opacity-80">
              Note: Email delivery is decoupled and requires configuring an SMTP/email provider in
              production.
            </p>
          </Alert>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="forgot-email">Email</Label>
          <Input
            id="forgot-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
            }}
            placeholder="you@company.com"
          />
        </div>

        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? 'Submitting…' : 'Send reset request'}
        </Button>

        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <Link to="/login" className="font-medium text-foreground underline underline-offset-4">
            Back to sign in
          </Link>
          <Link to="/reset-password" className="hover:text-foreground">
            Have a reset token?
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
