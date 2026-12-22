import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { StatusBadge } from '../components/ui/Badge';
import { EyeIcon, EyeOffIcon, LockIcon } from '../components/ui/Icons';
import './LoginPage.css';

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoNotice, setInfoNotice] = useState('');

  useEffect(() => {
    api.warmUp();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');
    setLoading(true);
    try {
      await signIn(email, password);
      navigate('/');
    } catch (err) {
      setError(err.message || 'Invalid credentials. Please check your email and password.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = () => {
    setError('');
    setInfoNotice('Contact your workspace administrator to reset your TOLII password.');
  };

  return (
    <div className="tolii-login">
      <div className="tolii-login__left">
        <div className="tolii-login__form-container">
          <div className="tolii-login__brand">
            <img src="/tolii-logo.png?v=2" alt="TOLII logo" className="tolii-login__brand-logo tolii-logo--light" />
            <img src="/tolii-logo-dark.png?v=2" alt="TOLII logo" className="tolii-login__brand-logo tolii-logo--dark" />
            <div>
              <div className="tolii-login__brand-name">TOLII</div>
              <div className="tolii-login__brand-sub">Team Workspace</div>
            </div>
          </div>

          <h1 className="tolii-login__title">
            Welcome to TOLII
            <br />
            Workspace
          </h1>
          <p className="tolii-login__subtitle">Your team&apos;s development and QA workspace.</p>

          {error && <div className="tolii-error-banner">{error}</div>}
          {infoNotice && <div className="tolii-login__info-banner">{infoNotice}</div>}

          <form className="tolii-login__form" onSubmit={handleSubmit} autoComplete="off">
            <Input
              label="Email"
              type="email"
              name="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Enter your email"
              error={error ? ' ' : ''}
              required
            />

            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              error={error ? ' ' : ''}
              rightAction={
                <button
                  type="button"
                  className="tolii-input-icon-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOffIcon size={15} /> : <EyeIcon size={15} />}
                </button>
              }
              required
            />

            <button
              type="button"
              className="tolii-login__forgot"
              onClick={handleForgotPassword}
            >
              Forgot password?
            </button>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              align="left"
              loading={loading}
              className="tolii-login__submit"
            >
              {loading ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>

          <div className="tolii-login__private-note">
            <LockIcon size={13} />
            <span>Private workspace · Invited members only</span>
          </div>
        </div>
      </div>

      <div className="tolii-login__right">
        <div className="tolii-login__hero">
          <div className="tolii-login__kicker">TOLII / PRODUCT ENGINEERING</div>
          <h2 className="tolii-login__hero-title">
            Ship together.
            <br />
            Verify with confidence.
          </h2>
          <p className="tolii-login__hero-subtitle">
            One private space for issues, QA handoffs, and Flutter releases.
          </p>

          <div className="tolii-login__handoff-card">
            <div className="tolii-login__handoff-kicker">QA HANDOFF / BUILD 25</div>
            <div className="tolii-login__handoff-title">TOLII-018 · Missing booking receipt</div>
            <div className="tolii-login__handoff-flow">
              <StatusBadge status="IN PROGRESS" />
              <span className="tolii-login__arrow">→</span>
              <StatusBadge status="DONE" />
              <span className="tolii-login__arrow">→</span>
              <StatusBadge status="VERIFIED" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
