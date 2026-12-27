import React from 'react';
import { Link } from 'react-router-dom';
import { useThemeStore } from '@/store/themeStore';
import Footer from '@/pages/modules/Footer';
import { getTermsAndConditionsClasses } from '@/styles/modules/termsAndConditionsStyles';

const PrivacyPolicy = () => {
  const { theme } = useThemeStore();
  const classes = getTermsAndConditionsClasses(theme);

  return (
    <div className={classes.container}>
      <main className={classes.mainContent}>
        <h1 className={classes.title}>Privacy Policy</h1>

        <div role="note" className={classes.demoNotice}>
          <strong>Demo Notice:</strong> BidBazaar is a sandboxed demo application built for demonstration and testing purposes. No real-money payments are processed, and shipping is simulated. Please do not submit sensitive personal or real financial information.
        </div>

        <section>
          <h2 className={classes.sectionTitle}>1. Overview</h2>
          <p className={classes.paragraph}>
            This Privacy Policy explains how BidBazaar collects, uses, and stores information within this sandboxed demo application. Because this is a demonstration environment, any policies here are for illustrative purposes and are governed by the laws of India, specifically the State of Maharashtra.
          </p>
        </section>

        <section>
          <h2 className={classes.sectionTitle}>2. Information We Collect</h2>
          <ul className={classes.list}>
            <li className={classes.listItem}>Account details you provide during registration or profile updates, such as your name, email address, and optional phone number.</li>
            <li className={classes.listItem}>Basic profile information if you choose to sign in with Google.</li>
            <li className={classes.listItem}>Marketplace activity such as listings, bids, orders, and wishlist items created while testing the app.</li>
          </ul>
        </section>

        <section>
          <h2 className={classes.sectionTitle}>3. Local Browser Storage</h2>
          <p className={classes.paragraph}>
            BidBazaar uses browser storage (<code>localStorage</code> and <code>sessionStorage</code>) to keep you signed in, remember your light/dark theme preference, and preserve navigation state during login flows.
          </p>
        </section>

        <section>
          <h2 className={classes.sectionTitle}>4. Test-Mode Payments</h2>
          <p className={classes.paragraph}>
            Order checkout uses Razorpay in sandbox/test mode only. No real bank accounts, cards, or funds are charged, and you should never enter real financial credentials.
          </p>
        </section>

        <section>
          <h2 className={classes.sectionTitle}>5. How We Use Information</h2>
          <p className={classes.paragraph}>
            Information in this demo is used solely to operate BidBazaar features such as authentication, live bidding, order status tracking, admin moderation, and demo notifications.
          </p>
        </section>

        <section>
          <h2 className={classes.sectionTitle}>6. Contact &amp; Related Policies</h2>
          <p className={classes.paragraph}>
            For questions about this demo Privacy Policy or to request removal of a test account, please contact <a href="mailto:ritikpal.work+bidbazaarsupport@gmail.com" className={classes.link}>ritikpal.work+bidbazaarsupport@gmail.com</a>. You can also review our <Link to="/terms-and-conditions" className={classes.link}>Terms and Conditions</Link> and <Link to="/help" className={classes.link}>Help &amp; FAQ</Link>.
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
};

export default PrivacyPolicy;
