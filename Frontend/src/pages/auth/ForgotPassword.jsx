import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useThemeStore } from '@/store/themeStore';
import { getAuthPageClasses } from '@/styles/auth/authPageStyles';
import { Button } from '@/components/ui/button';
import { googleAuth } from '@/data/api';

const ForgotPassword = () => {
  const theme = useThemeStore((state) => state.theme);
  const navigate = useNavigate();

  const {
    buttonClasses,
    googleButtonClasses,
    googleLogoClasses,
    containerClasses,
    headingClasses,
    linkClasses,
    paragraphClasses,
    closeButtonClasses,
    backgroundClasses,
    separatorContainerClasses,
    separatorLineClasses,
    separatorTextClasses,
  } = getAuthPageClasses(theme);

  const isDark = theme === 'dark';

  const handleGoogleLogin = () => {
    googleAuth();
  };

  return (
    <div className={`${backgroundClasses} flex-col`}>
      <div className={containerClasses}>
        <button
          type="button"
          onClick={() => navigate('/login')}
          className={closeButtonClasses}
          aria-label="Close"
        >
          &times;
        </button>
        <h2 className={headingClasses}>Forgot Password</h2>

        <div
          role="note"
          className={`mb-6 rounded-xl border px-4 py-3.5 text-sm leading-relaxed ${
            isDark
              ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
              : 'border-amber-300 bg-amber-50 text-amber-900'
          }`}
        >
          <p className="font-semibold mb-1">Password reset is disabled in this demo</p>
          <p>
            Self-service password reset has not been enabled yet in this sandboxed demo environment.
            To access BidBazaar, please continue with Google Sign-In or create a new test account.
          </p>
        </div>

        <div className="space-y-3">
          <Button
            type="button"
            onClick={() => navigate('/register')}
            className={buttonClasses}
          >
            Create a New Test Account
          </Button>

          <div className={separatorContainerClasses}>
            <div className={separatorLineClasses}></div>
            <span className={`shrink mx-4 ${separatorTextClasses}`}>Or</span>
            <div className={separatorLineClasses}></div>
          </div>

          <Button
            type="button"
            onClick={handleGoogleLogin}
            className={googleButtonClasses}
          >
            <img src="/images/Google_PNG.png" alt="Google logo" className={googleLogoClasses} />
            Continue with Google
          </Button>
        </div>

        <p className={paragraphClasses}>
          Remember your password?{' '}
          <button type="button" onClick={() => navigate('/login')} className={linkClasses}>
            Back to Login
          </button>
        </p>
      </div>
    </div>
  );
};

export default ForgotPassword;
