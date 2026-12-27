import React from 'react';
import { Link } from 'react-router-dom';
import { useThemeStore } from '@/store/themeStore';
import Footer from '@/pages/modules/Footer';
import { getTermsAndConditionsClasses } from '@/styles/modules/termsAndConditionsStyles';

const ShippingReturns = () => {
  const { theme } = useThemeStore();
  const classes = getTermsAndConditionsClasses(theme);

  return (
    <div className={classes.container}>
      <main className={classes.mainContent}>
        <h1 className={classes.title}>Shipping &amp; Returns</h1>

        <div role="note" className={classes.demoNotice}>
          <strong>Demo Notice:</strong> BidBazaar is a sandboxed demo application. All shipments, tracking numbers, and orders are simulated for demonstration purposes—no physical items are shipped and no real payments or refunds occur.
        </div>

        <section>
          <h2 className={classes.sectionTitle}>1. Simulated Shipping Process</h2>
          <p className={classes.paragraph}>
            After an auction ends and the winning buyer completes test-mode checkout, the seller can mark the order as shipped. BidBazaar automatically assigns a simulated courier (<code>DemoExpress</code>) and a mock tracking number to demonstrate the fulfillment workflow.
          </p>
        </section>

        <section>
          <h2 className={classes.sectionTitle}>2. Delivery Confirmation</h2>
          <p className={classes.paragraph}>
            Orders move through four demo stages: <strong>Awaiting Payment</strong>, <strong>Paid</strong>, <strong>In Transit</strong>, and <strong>Delivered</strong>. Once an order is marked as shipped, buyers can confirm receipt from <Link to="/orders" className={classes.link}>My Orders</Link> to complete the transaction.
          </p>
        </section>

        <section>
          <h2 className={classes.sectionTitle}>3. Checkout Fees</h2>
          <p className={classes.paragraph}>
            At checkout, the demo order total includes the winning bid plus the Buyer Protection Fee (5% + ₹100). Learn more in our <Link to="/buyers-protection-page" className={classes.link}>Buyer Protection Policy</Link>.
          </p>
        </section>

        <section>
          <h2 className={classes.sectionTitle}>4. Returns &amp; Disputes</h2>
          <p className={classes.paragraph}>
            Because no physical goods change hands in this sandboxed environment, real-world returns and monetary refunds are not processed. You can review how buyer protection, exclusions, and dispute resolution are modeled in our <Link to="/buyers-protection-page" className={classes.link}>Buyer Protection Policy</Link>.
          </p>
        </section>

        <section>
          <h2 className={classes.sectionTitle}>5. Contact &amp; Help</h2>
          <p className={classes.paragraph}>
            If you have questions about how the demo order flow works, visit our <Link to="/help" className={classes.link}>Help &amp; FAQ</Link>, read our <Link to="/terms-and-conditions" className={classes.link}>Terms and Conditions</Link>, or email <a href="mailto:ritikpal.work+bidbazaarsupport@gmail.com" className={classes.link}>ritikpal.work+bidbazaarsupport@gmail.com</a>.
          </p>
        </section>
      </main>
      <Footer />
    </div>
  );
};

export default ShippingReturns;
