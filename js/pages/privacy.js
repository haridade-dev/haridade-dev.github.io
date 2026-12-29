/**
 * /privacy — Privacy Policy. Static legal content rendered through the shared
 * legal-page chrome (pages/legal.js).
 */
import {
  legalPage,
  legalLink,
  legalP,
  legalKv,
  legalIconList,
  legalDiscList,
  legalBorderBlock,
  legalTable,
  legalCardGrid,
} from './legal.js';

export const privacyPage = legalPage({
  icon: 'shield-check',
  title: 'Privacy Policy',
  description:
    'HariFile Privacy Policy — what personal data we collect, why we collect it, how we use it, and the rights you have regarding your information.',
  intro:
    'HariFile is designed with privacy at its core. This policy explains what personal data we collect, why we collect it, how we use it, and the rights you have regarding your information.',

  sections: [
    {
      icon: 'info',
      title: 'Introduction &amp; Scope',
      body: `
        ${legalP(
          'HariFile is an online cloud storage and file sharing platform operated by WOJTEK SAS, a company registered in France. We are committed to protecting the privacy of all individuals who use our Service, and we have designed our platform to collect as little personal data as possible.'
        )}
        ${legalP(
          'This Privacy Policy applies to all Users of the HariFile platform, whether accessing the Service as a guest, a registered free user, or a Premium subscriber. It describes our practices regarding the collection, use, storage, and disclosure of personal data, as well as the choices and rights available to you.'
        )}
        ${legalP(
          'By using HariFile, you acknowledge that you have read and understood this Privacy Policy. If you do not agree with any part of it, you should discontinue use of the Service.'
        )}
      `,
    },

    {
      icon: 'building-2',
      title: 'Data Controller',
      body: `
        ${legalP('The data controller responsible for the processing of personal data collected through the HariFile platform is:')}
        ${legalKv([
          ['Company:', 'WOJTEK SAS'],
          ['Address:', '78, Avenue des Champs-Élysées, 75008 Paris, France'],
          ['Registration:', '889 963 708 R.C.S. Paris'],
          ['Contact:', legalLink('/contact', 'Contact Form')],
        ])}
        ${legalP(
          'For subscription payments, the independent data controller for billing-related personal data is Number X Europe OÜ (reg. 16634149, Vesivärava tn 50-201, 10152 Tallinn, Estonia). Please refer to their privacy policy for information on how they process payment data.'
        )}
      `,
    },

    {
      icon: 'database',
      title: 'Data We Collect',
      body: `
        ${legalP('HariFile collects only the minimum data necessary to provide the Service. The information we collect depends on how you use the platform:')}
        <div class="space-y-5">
          ${legalBorderBlock(
            'Guest Access',
            'When using HariFile as a guest without creating an account, we do not collect any personal data. A temporary session identifier is generated for technical purposes but is not linked to any identifiable individual.',
            'border-emerald-500/70'
          )}
          ${legalBorderBlock(
            'Free Account',
            'When you create a free account, we collect and store your email address. This serves as your account identifier and is used exclusively to send you secure login links. No password is required or stored. We do not collect your name, phone number, physical address, or any other personal identifiers.',
            'border-sky-500/70'
          )}
          ${legalBorderBlock(
            'Premium Account',
            'When you upgrade to Premium, additional billing-related information is collected as necessary to process payments and generate invoices. This may include your name, billing address, and payment method details. For recurring subscriptions, this data is processed by our merchant of record, Number X Europe OÜ. For Pay-as-You-Go and one-shot yearly payments, this data is processed directly by WOJTEK SAS.',
            'border-amber-500/70'
          )}
          ${legalBorderBlock(
            'Automatically Collected Data',
            'Like most online services, our servers automatically log certain technical information when you access the platform, including your IP address, browser type, operating system, referring URLs, and timestamps of requests. These logs are retained for a limited period and are used exclusively for security, abuse prevention, rate limiting, and platform diagnostics. They are not used for profiling, tracking, or marketing purposes.',
            'border-slate-500/70'
          )}
        </div>
      `,
    },

    {
      icon: 'clipboard-list',
      title: 'Purpose &amp; Legal Basis for Processing',
      body: `
        ${legalP(
          'We process personal data only for specified, explicit, and legitimate purposes, and we do not process data in a manner incompatible with those purposes. The legal basis for each processing activity is set out below:'
        )}
        ${legalTable(
          ['Purpose', 'Data Involved', 'Legal Basis'],
          [
            ['Account creation &amp; authentication', 'Email address', 'Performance of contract'],
            ['Premium payment processing', 'Billing details, payment information', 'Performance of contract'],
            [
              'Service communication (login links, payment confirmations, account notifications)',
              'Email address',
              'Performance of contract',
            ],
            ['Security, abuse prevention &amp; rate limiting', 'IP address, server logs', 'Legitimate interest'],
            [
              'Legal compliance (responding to lawful requests, maintaining records)',
              'All collected data as necessary',
              'Legal obligation',
            ],
          ]
        )}
      `,
    },

    {
      icon: 'share-2',
      title: 'Data Sharing &amp; Third Parties',
      body: `
        ${legalP(
          'We do not sell, rent, or trade personal data to third parties. We do not share personal data with advertisers, data brokers, or analytics companies. Data is only shared in the following limited circumstances:'
        )}
        ${legalIconList([
          [
            'circle-check',
            '<strong class="text-white">Payment Processors:</strong> For subscription payments, billing data is processed by our merchant of record, Number X Europe OÜ. For other payment methods, data may be shared with the payment provider strictly as necessary to complete the transaction.',
          ],
          [
            'circle-check',
            '<strong class="text-white">Infrastructure Providers:</strong> Our servers and network infrastructure are operated by trusted hosting providers. These providers process data solely on our instructions and under contractual obligations that ensure equivalent data protection.',
          ],
          [
            'circle-check',
            '<strong class="text-white">Legal Compliance:</strong> We may disclose data when required by law, such as in response to a valid court order, subpoena, or law enforcement request. We carefully review each request and only disclose the minimum data necessary to comply. Where permitted, we notify affected Users before disclosure.',
          ],
        ])}
      `,
    },

    {
      icon: 'clock',
      title: 'Data Retention',
      body: `
        ${legalP(
          'Personal data is retained only for as long as necessary to fulfill the purposes for which it was collected, or as required by applicable law:'
        )}
        ${legalDiscList([
          `<strong class="text-white">Account Data:</strong> Email addresses are retained for the duration of the account's existence. Upon account deletion, the email address is removed from our active systems.`,
          '<strong class="text-white">Billing Data:</strong> Invoicing records are retained for the period required by applicable tax and accounting laws (typically 10 years under French law).',
          '<strong class="text-white">Server Logs:</strong> Technical logs containing IP addresses are retained for a short period (generally up to 30 days) and are then automatically purged, unless preservation is required for an ongoing security investigation or legal matter.',
          '<strong class="text-white">User Content:</strong> Files and folders uploaded by Users are retained according to the storage terms applicable to their account tier. Free accounts are subject to ephemeral storage; Premium accounts enjoy permanent storage. Deleted content is removed from our servers in a timely manner.',
        ])}
      `,
    },

    {
      icon: 'lock-keyhole',
      title: 'Data Security',
      body: `
        ${legalP(
          'We implement and maintain appropriate technical and organizational measures to protect personal data against unauthorized access, alteration, disclosure, or destruction:'
        )}
        ${legalCardGrid([
          [
            'shield-check',
            'Encryption',
            'All data transmitted to and from HariFile is encrypted in transit using TLS. Content stored on our servers is encrypted at rest. We strongly recommend Users encrypt sensitive files locally before uploading for an additional layer of protection.',
          ],
          [
            'key-round',
            'Access Control',
            'Access to our servers and infrastructure is strictly limited to authorized personnel. Physical access to our datacenters is monitored, logged, and restricted through multiple layers of security.',
          ],
          [
            'user-lock',
            'Authentication',
            `HariFile uses a passwordless authentication system. Login links are sent exclusively to the User's registered email address and expire after use. This eliminates the risk of password-based attacks such as credential stuffing and brute force.`,
          ],
          [
            'refresh-cw',
            'Continuous Improvement',
            'We regularly review and update our security practices to address evolving threats. Our infrastructure is designed with defense-in-depth principles, and we monitor for anomalies that may indicate unauthorized activity.',
          ],
        ])}
      `,
    },

    {
      icon: 'cookie',
      title: 'Cookies &amp; Similar Technologies',
      body: `
        ${legalP(
          'HariFile uses only essential cookies and local storage that are strictly necessary for the operation of the platform. These include:'
        )}
        ${legalDiscList([
          '<strong class="text-white">Session &amp; Authentication:</strong> Technical tokens stored in your browser to maintain your login session and remember your preferences (such as selected upload proxy). These are essential for the Service to function.',
          '<strong class="text-white">Guest Sessions:</strong> A temporary identifier stored locally to associate your browser with a guest session for the duration of your visit.',
        ])}
        ${legalP(
          'We do not use tracking cookies, advertising cookies, analytics cookies, or any third-party cookies. We do not deploy fingerprinting scripts, beacons, or similar tracking technologies.'
        )}
      `,
    },

    {
      icon: 'hand',
      title: 'Your Rights',
      body: `
        ${legalP(
          'Under applicable data protection laws — including the General Data Protection Regulation (GDPR) for Users in the European Economic Area — you have the following rights regarding your personal data:'
        )}
        ${legalCardGrid([
          [
            null,
            'Right of Access',
            'You may request confirmation of whether we process your personal data and obtain a copy of that data.',
          ],
          [
            null,
            'Right of Rectification',
            'You may request correction of inaccurate or incomplete personal data we hold about you.',
          ],
          [
            null,
            'Right of Erasure',
            'You may request deletion of your personal data, subject to legal retention obligations. You can delete your account and associated data at any time.',
          ],
          [
            null,
            'Right to Restrict Processing',
            'You may request that we limit how we process your data in certain circumstances defined by law.',
          ],
          [
            null,
            'Right to Data Portability',
            'You may request a copy of your data in a structured, machine-readable format for transfer to another service.',
          ],
          [
            null,
            'Right to Object',
            'You may object to processing based on legitimate interests. We will cease processing unless we demonstrate compelling legitimate grounds.',
          ],
        ])}
        ${legalP(
          `To exercise any of these rights, please contact us through our ${legalLink('/contact', 'contact page')}. We will respond to your request within the timeframe required by applicable law (generally within one month). We may need to verify your identity before processing your request. There is no fee for exercising these rights unless the request is manifestly unfounded or excessive.`
        )}
        ${legalP(
          `If you believe our processing of your personal data violates applicable law, you have the right to lodge a complaint with a supervisory authority — in France, the <strong class="text-white">Commission Nationale de l'Informatique et des Libertés (CNIL)</strong> at ${legalLink('https://www.cnil.fr', 'www.cnil.fr')}.`
        )}
      `,
    },

    {
      icon: 'globe',
      title: 'International Data Transfers',
      body: `
        ${legalP(
          'HariFile operates storage datacenters in Paris (France) and Phoenix (United States), with a global network of upload and download proxy servers. As a result, your Content may be stored and processed in jurisdictions outside your country of residence.'
        )}
        ${legalP(
          'When we transfer personal data outside the European Economic Area, we ensure that appropriate safeguards are in place in accordance with applicable data protection laws. For transfers to the United States, we rely on standard contractual clauses or other legally recognized transfer mechanisms. Users concerned about data locality may select their preferred upload proxy region in their profile settings.'
        )}
      `,
    },

    {
      icon: 'history',
      title: 'Changes to This Policy',
      body: legalP(
        'We may update this Privacy Policy from time to time to reflect changes in our practices, technology, legal requirements, or the features of our Service. Material changes will be communicated to registered Users by email or through a notice on the platform. The latest version will always be available on this page. Continued use of the Service after changes take effect constitutes acceptance of the revised policy.'
      ),
    },

    {
      icon: 'mail',
      title: 'Contact &amp; Questions',
      body: legalP(
        `For any questions about this Privacy Policy, to exercise your data protection rights, or to raise a concern about how we handle your personal data, please reach out through our ${legalLink('/contact', 'contact page')}. We are committed to addressing all privacy-related inquiries promptly and transparently.`
      ),
    },
  ],
});
