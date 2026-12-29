/**
 * /terms — Terms of Service. Static legal content rendered through the shared
 * legal-page chrome (pages/legal.js).
 */
import {
  legalPage,
  legalLink,
  legalP,
  legalKv,
  legalNote,
  legalDefs,
  legalSub,
  legalIconList,
  legalDiscList,
  legalBorderBlock,
} from './legal.js';

export const termsPage = legalPage({
  icon: 'scroll-text',
  title: 'Terms of Service',
  description: 'HariFile Terms of Service — the rules governing the use of the HariFile cloud storage and file sharing platform.',
  intro:
    'Please read these Terms of Service carefully before using HariFile. By accessing or using our platform, you agree to be bound by these terms. If you do not agree, you may not use our services.',

  sections: [
    {
      icon: 'building-2',
      title: 'Company Information',
      body: `
        ${legalP('HariFile is a cloud storage and file sharing platform operated by:')}
        ${legalKv([
          ['Company:', 'WOJTEK SAS'],
          ['Capital:', '€1,000'],
          ['Address:', '78, Avenue des Champs-Élysées, 75008 Paris, France'],
          ['Registration:', '889 963 708 R.C.S. Paris'],
          ['Contact:', `${legalLink('/contact', 'Contact Form')} — +33 9 81 19 38 44`],
        ])}
      `,
    },

    {
      icon: 'bookmark',
      title: 'Definitions',
      body: legalDefs([
        [
          '"HariFile"',
          'Refers to the cloud storage and file sharing platform operated by WOJTEK SAS, accessible at gofile.io and its associated domains.',
        ],
        [
          '"Service"',
          'All features, functionalities, and infrastructure provided by HariFile, including but not limited to file upload, storage, sharing, API access, and content delivery.',
        ],
        [
          '"User"',
          'Any individual or entity accessing or using the Service, whether as a guest, a registered free user, or a Premium subscriber.',
        ],
        [
          '"Content"',
          'Any file, data, text, image, video, audio, or other material uploaded to, stored on, or shared through the Service by a User.',
        ],
        [
          '"Premium"',
          'Any paid tier of the Service, including both Subscription and Pay-as-You-Go plans, offering enhanced features and allowances.',
        ],
      ]),
    },

    {
      icon: 'user-plus',
      title: 'Account Types &amp; Registration',
      body: `
        <div class="space-y-5">
          <div class="space-y-2">
            ${legalSub('Guest Access', 'ghost')}
            ${legalP(
              'Users may access basic upload and sharing functionality without registration. A guest session is automatically created upon first connection. Guest sessions are ephemeral and intended for quick, temporary sharing. No personal data is required.'
            )}
          </div>
          <div class="space-y-2">
            ${legalSub('Free Account', 'user-round')}
            ${legalP(
              'To create a free account, Users must provide a valid email address. A secure login link is sent to that address — no password is required. The email address serves as the account identifier. Free accounts provide access to the File Manager, basic API operations, and the ability to manage content across sessions. Free accounts are subject to ephemeral storage retention policies and display advertisements.'
            )}
          </div>
          <div class="space-y-2">
            ${legalSub('Premium Account', 'crown', 'text-amber-400')}
            ${legalP(
              `Users may upgrade to a Premium account via Subscription or Pay-as-You-Go plans. Premium unlocks permanent storage, increased traffic allowances, direct link generation, advanced file manager features, full API access, CDN capabilities, priority server access, and an ad-free experience. Premium features and allowances are detailed on the ${legalLink('/premium', 'Premium page')} and may evolve over time.`
            )}
          </div>
          ${legalNote(
            '<strong class="text-white">Accuracy of Information:</strong> The User guarantees that all information provided during registration and account usage is true, accurate, current, and complete. HariFile reserves the right to suspend or terminate any account found to be using false, inaccurate, or incomplete information.'
          )}
        </div>
      `,
    },

    {
      icon: 'cloud-upload',
      title: 'Service Description',
      body: `
        ${legalP(
          'HariFile provides a cloud storage platform that allows Users to upload, store, organize, and share digital content. The Service operates across multiple geographic regions with storage datacenters in Paris (France) and Phoenix (United States), and a global network of upload and download proxy servers to optimize performance worldwide.'
        )}
        ${legalP(
          'Users may share content publicly via download pages or keep content private within their account. Premium Users may additionally generate direct links for embedding, integration, and content delivery, with configurable access controls including password protection, IP restrictions, domain allow/block lists, and expiration dates.'
        )}
        ${legalP(
          `HariFile also provides a REST API, documented at ${legalLink('/api', '/api')}, enabling programmatic access to upload, manage, and serve content. The API is currently in BETA and is subject to change. Most API endpoints require a Premium account.`
        )}
        ${legalP(
          'HariFile acts as a hosting provider within the meaning of applicable legislation. Content stored on HariFile is under the sole responsibility of the User who uploaded it. HariFile does not claim ownership over User Content and does not monitor, screen, or review Content unless required by law or in response to a valid abuse report.'
        )}
      `,
    },

    {
      icon: 'gift',
      title: 'Free Services',
      body: `
        ${legalP(
          'HariFile offers a free tier intended for quick, temporary file sharing. Free accounts are subject to the following conditions, which the User expressly acknowledges and accepts:'
        )}
        ${legalIconList([
          [
            'clock',
            '<strong class="text-white">Ephemeral Storage:</strong> Content on free accounts is retained for a limited period. While content that remains actively downloaded may be kept longer, HariFile does not guarantee any specific retention duration for free accounts and may delete inactive content at any time without notice.',
          ],
          [
            'arrow-left-right',
            '<strong class="text-white">Traffic Allowance:</strong> Free accounts are subject to a monthly traffic cap. Traffic may be counted by IP address; Users on shared IPs (schools, offices, VPNs) may have their usage aggregated with other Users on the same IP.',
          ],
          [
            'megaphone',
            '<strong class="text-white">Advertising:</strong> Free accounts display advertisements. The User agrees that HariFile may serve ads through its platform as part of the free offering.',
          ],
          [
            'star',
            '<strong class="text-white">Feature Limitations:</strong> Certain features — including direct links, cold storage import, advanced file manager operations, and most API endpoints — are reserved for Premium accounts.',
          ],
        ])}
      `,
    },

    {
      icon: 'credit-card',
      title: 'Premium Services &amp; Payment',
      body: `
        <div class="space-y-5">
          <div class="space-y-2">
            ${legalSub('Subscription Plans')}
            ${legalP(
              `Subscription plans provide a fixed monthly allowance of storage and traffic for a recurring fee. Subscriptions renew automatically at the end of each billing period unless cancelled. Current pricing and allowances are published on the ${legalLink('/premium', 'Premium page')} and may be updated from time to time.`
            )}
            ${legalNote(
              '<strong class="text-white">Important:</strong> Recurring subscription payments are processed by a third-party merchant of record, not by HariFile. Please refer to the Merchant of Record subsection below for details.'
            )}
          </div>
          <div class="space-y-2">
            ${legalSub('Pay-as-You-Go &amp; One-Shot Payments')}
            ${legalP(
              'Pay-as-You-Go is a credit-based model where Users are charged based on actual storage consumed and data transferred. A minimum monthly usage fee applies. Users may purchase credits in advance. Unused credits do not roll over indefinitely. Pay-as-You-Go credits and yearly Premium one-shot payments are processed directly by HariFile (WOJTEK SAS).'
            )}
          </div>
          <div class="space-y-2">
            ${legalSub('Merchant of Record (Subscriptions)')}
            ${legalP(
              'All recurring subscription payments are processed by our designated merchant of record. The merchant of record is responsible for payment processing, billing, invoicing, and handling payment-related inquiries for subscription plans. By subscribing, you enter into a payment relationship with the merchant of record for the recurring billing component, while the Service itself continues to be provided by HariFile (WOJTEK SAS).'
            )}
            ${legalKv([
              ['Company:', 'Number X Europe OÜ'],
              ['Registration:', '16634149'],
              ['Address:', 'Vesivärava tn 50-201, Kesklinna linnaosa, 10152 Tallinn, Harju maakond, Estonia'],
            ])}
          </div>
          <div class="space-y-2">
            ${legalSub('Payment Terms')}
            ${legalP(
              'All payments are processed at the time of order. Upon successful payment, the User receives a confirmation email. The order is final once payment is confirmed. Premium features are activated immediately upon successful payment processing.'
            )}
            ${legalP(
              `In the event of payment failure for a Subscription plan, the User's account is downgraded to a free account with the associated features and limitations. HariFile will make reasonable efforts to notify the User of any payment issues by email.`
            )}
          </div>
          <div class="space-y-2">
            ${legalSub('Refunds')}
            ${legalP(
              'Due to the digital nature of the Service, payments are generally non-refundable once the Service has been provided. However, each case is evaluated individually. Refunds may be granted in cases of demonstrable error, unresolved technical issues attributable to HariFile, or payments made in error. The User acknowledges that the statutory 14-day withdrawal period applicable to consumer contracts does not apply once the Service has commenced.'
            )}
            ${legalP(
              `For subscription-related refund requests, please contact the merchant of record. For refunds related to Pay-as-You-Go credits or one-shot yearly payments, please contact HariFile through the ${legalLink('/contact', 'contact page')}.`
            )}
          </div>
        </div>
      `,
    },

    {
      icon: 'triangle-alert',
      title: 'User Obligations &amp; Prohibited Use',
      body: `
        ${legalP(
          'The User is solely responsible for all Content they upload to, store on, or share through HariFile. The User agrees not to use the Service — and not to permit or enable others to use the Service — for any of the following purposes:'
        )}
        <div class="space-y-4">
          ${legalBorderBlock(
            'Illegal Content',
            'Uploading, storing, sharing, or distributing any content that violates applicable local, national, or international laws. This includes — but is not limited to — child sexual abuse material (CSAM), terrorist propaganda, content promoting violent extremism, and any material deemed unlawful in jurisdictions where HariFile operates or where the User resides.'
          )}
          ${legalBorderBlock(
            'Intellectual Property Infringement',
            'Uploading, storing, sharing, or distributing any content that infringes upon the copyright, trademark, patent, trade secret, or other intellectual property rights of any third party. This includes pirated software, unlicensed media, counterfeit goods, and any content used without the express authorization of the rights holder.'
          )}
          ${legalBorderBlock(
            'Harmful &amp; Malicious Content',
            'Distributing malware, viruses, ransomware, spyware, phishing kits, or any other malicious software or code. Also prohibited are materials designed to compromise the security, privacy, or integrity of any individual, organization, computer system, or network.'
          )}
          ${legalBorderBlock(
            'Hate Speech, Harassment &amp; Abuse',
            'Content that incites hatred, violence, or discrimination against individuals or groups based on race, ethnicity, religion, gender, sexual orientation, disability, or any protected characteristic. Also prohibited: content used for harassment, stalking, doxing, blackmail, extortion, or targeted intimidation of any individual or group.'
          )}
          ${legalBorderBlock(
            'Platform Abuse',
            `Attempting to circumvent storage limits, traffic allowances, or rate limits through automated means, multiple accounts, or other deceptive practices. Using the Service to send spam or unsolicited commercial communications. Interfering with or disrupting the integrity, security, or performance of the Service, its infrastructure, or any other user's enjoyment of the platform. Attempting to gain unauthorized access to accounts, systems, or data belonging to HariFile or other Users. Excessively consuming resources in a manner that degrades the experience for other Users.`
          )}
        </div>
        ${legalNote(
          `<strong class="text-white">Enforcement:</strong> HariFile reserves the right to remove any Content that violates these terms, suspend or terminate any account engaged in prohibited activity, and refer serious violations — particularly those involving CSAM, terrorism, or imminent threats — to the appropriate law enforcement authorities. For full details on our moderation practices, please see our ${legalLink('/abusepolicy', 'Abuse Policy')}.`
        )}
      `,
    },

    {
      icon: 'copyright',
      title: 'Intellectual Property',
      body: `
        ${legalP(
          'All elements of the HariFile platform itself — including but not limited to the website, user interface, logos, graphics, trademarks, software, API, documentation, and infrastructure — are the exclusive property of WOJTEK SAS and are protected by French and international intellectual property laws, including copyright and database protection legislation.'
        )}
        ${legalP(
          `The User retains full ownership of all Content they upload to the Service. By using the Service, the User grants HariFile a limited, non-exclusive, worldwide, royalty-free license to store, process, and serve the User's Content solely as necessary to provide the Service (including making public Content accessible through download pages and direct links as configured by the User). This license terminates when the User deletes the Content or when the Content is removed in accordance with these Terms.`
        )}
        ${legalP(
          `HariFile respects the intellectual property rights of others and expects its Users to do the same. Rights holders who believe their work has been infringed may submit a notice through our ${legalLink('/contact', 'contact page')}. We respond promptly to properly submitted notices that comply with applicable laws, including the Digital Millennium Copyright Act (DMCA).`
        )}
      `,
    },

    {
      icon: 'shield-check',
      title: 'Data &amp; Privacy',
      body: `
        ${legalP(
          `HariFile is committed to minimizing data collection. In its most basic use (guest access), HariFile collects no personal data whatsoever. When a free account is created, only the User's email address is stored. When a Premium subscription is purchased, billing-related information is collected as necessary to generate invoices and process payments. Under no circumstances will HariFile sell or rent personal data to third parties.`
        )}
        ${legalP(
          'Content stored on HariFile is encrypted at rest on our servers. However, HariFile is not an end-to-end encrypted service — server-side encryption is used, which allows HariFile to provide features such as direct links, ZIP generation, and content scanning. Users requiring maximum confidentiality are encouraged to encrypt files locally before uploading.'
        )}
        ${legalP(
          `For complete details on how we collect, use, and protect personal data, please refer to our ${legalLink('/privacy', 'Privacy Policy')}.`
        )}
      `,
    },

    {
      icon: 'server',
      title: 'Service Availability &amp; Liability',
      body: `
        ${legalP(
          'HariFile strives to maintain high availability and performance, but given the inherent complexities of internet infrastructure, the Service is provided on an "as is" and "as available" basis. HariFile is subject to a general obligation of means, not an obligation of result.'
        )}
        ${legalP('HariFile shall not be held liable for damages arising from:')}
        ${legalDiscList([
          'Service interruptions, downtime, or degradation, whether planned or unplanned',
          `Data loss, corruption, or unauthorized access resulting from circumstances beyond HariFile's reasonable control`,
          'Actions taken in compliance with legal obligations, including content removal in response to valid abuse reports or law enforcement requests',
          'Third-party services, websites, or content linked to or from the HariFile platform',
          'The conduct or Content of any User',
        ])}
        ${legalP(
          `HariFile's total liability, whether in contract, tort, or otherwise, shall not exceed the amount paid by the User to HariFile in the twelve months preceding the event giving rise to the claim. For free accounts, HariFile's liability is limited to the fullest extent permitted by applicable law.`
        )}
      `,
    },

    {
      icon: 'door-open',
      title: 'Account Termination',
      body: `
        ${legalP(
          '<strong class="text-white">By the User:</strong> Users may stop using the Service at any time. Premium subscriptions may be cancelled through the profile page; cancellation takes effect at the end of the current billing period. Users may delete their Content and request account deletion at any time.'
        )}
        ${legalP(
          '<strong class="text-white">By HariFile:</strong> HariFile reserves the right to suspend or terminate any account, with or without notice, in the following circumstances:'
        )}
        ${legalDiscList([
          'Violation of these Terms of Service or the Abuse Policy',
          'Engagement in illegal activity through the platform',
          'Extended account inactivity exceeding one year, for security and data integrity purposes',
          'Non-payment of Premium fees',
          'Force majeure events or circumstances that make continued service provision impossible or impractical',
        ])}
        ${legalP(
          `Upon termination, the User's right to access the Service ceases immediately. HariFile may delete all Content associated with the terminated account. HariFile shall not be liable to the User or any third party for termination of access to the Service.`
        )}
      `,
    },

    {
      icon: 'refresh-cw',
      title: 'Modifications to These Terms',
      body: `
        ${legalP(
          'HariFile reserves the right to modify these Terms of Service at any time. Material changes will be communicated to registered Users by email or through a notice on the platform. For non-material changes, the updated Terms will be published on this page.'
        )}
        ${legalP(
          'Continued use of the Service after modifications become effective constitutes acceptance of the revised Terms. If the User does not agree to the changes, they must discontinue use of the Service and may terminate their account. HariFile also reserves the right to modify, suspend, or discontinue any aspect of the Service, temporarily or permanently, with or without notice, including but not limited to feature sets, storage limits, traffic allowances, and pricing.'
        )}
      `,
    },

    {
      icon: 'scale',
      title: 'Governing Law &amp; Jurisdiction',
      body: `
        ${legalP(
          'These Terms of Service shall be governed by and construed in accordance with the laws of France, without regard to conflict of law principles. Any dispute arising from or relating to these Terms or the use of the Service shall be subject to the exclusive jurisdiction of the competent courts of Paris, France.'
        )}
        ${legalP(
          `For any exchange of information by email, the date and time recorded on HariFile's servers shall be authoritative between the parties. All formal notifications and communications provided for in these Terms shall be considered validly delivered if addressed by registered mail with return receipt to the company address stated in Section 1.`
        )}
        ${legalP(
          `The User acknowledges that digital records, logs, messages, and data stored in HariFile's computer systems may be used as evidence in the context of any dispute relating to these Terms.`
        )}
      `,
    },

    {
      icon: 'mail',
      title: 'Questions &amp; Contact',
      body: legalP(
        `If you have any questions about these Terms of Service, or if you need to contact HariFile for any legal or administrative matter, please reach out through our ${legalLink('/contact', 'contact page')} or by registered mail at the address listed in Section 1. We are committed to addressing all inquiries promptly and professionally.`
      ),
    },
  ],
});
