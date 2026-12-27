# AnyPath Privacy Policy

Effective December 15, 2026

This English translation is for your convenience. If it differs from the [Chinese version](https://anypath.org/privacy), the Chinese version applies.

This policy explains how the official AnyPath space `https://space.anypath.org` and its apps (together, the “Service”) collect, use, store and protect your personal information. Self-hosted servers are managed by the people who run them and are not covered by this policy.

## 1. Information we collect
| Information | Purpose | Required |
| --- | --- | --- |
| Email address | Signing up, signing in, verification codes and important notices | Yes |
| Password | Verifying your sign-in. The server stores only a salted digest, never the password itself | Yes |
| Session and device credentials | Keeping you signed in and connecting your devices. The server stores only digests | Yes |
| Device name, platform, time added and last seen | Showing and managing your devices under “My devices”, and emailing you when a new device signs in | When you use device functions |
| Device network information: public key, device network address, and the public address and port of the device when it connects | Letting the devices of your account connect to each other | When you use device functions |
| Bytes forwarded, added up per month | Limiting the speed and monthly amount of forwarded traffic | When you use device functions |
| IP address, time of requests, app version | Security, rate limits and troubleshooting | Yes |

We do **not** collect:
- the content of files on your devices;
- accounts or passwords of cloud drives, or credentials of other third-party services;
- your contacts, location or photos.

These stay on your own devices. When you view or save files on another device, requests and content are only forwarded through the server in real time and are never written to its disk.

Folders you choose to share on a device are open only to devices of the same account. Nothing is shared by default. Files between devices go directly over the end-to-end encrypted device network where possible. When devices cannot connect directly, they go through a relay we run, which cannot decrypt them. When the device network is not available, they are forwarded by the account server in real time, also without being written to its disk.

## 2. How we use information
We use the information above only to:
- provide and maintain the Service;
- keep accounts secure and prevent abuse;
- meet legal obligations.

We do not use your information for advertising, do not sell it and do not use it to train models.

## 3. Processors and sharing
- **Cloudflare:** provides DNS and email delivery for the Service and processes your email address and the emails with verification codes.
- **Otherwise:** we do not give your personal information to third parties unless the law or an authority entitled by law requires it.

## 4. How long and where information is stored
- **Account data:** until you close your account. Board records and AI write keys stored by earlier versions were deleted when those functions were removed.
- **Device and device network information:** until you remove the device, change your password or close your account. Monthly forwarded traffic is kept until you close your account.
- **Access logs:** at most 30 days.
- **Backups:** at most 30 days, then overwritten.
- **Verification codes:** expire after 10 minutes and are then deleted.
- **Processing in other countries:** processing by Cloudflare may involve servers outside China. By using the Service you agree to this.

## 5. Security
- All transfers are encrypted with HTTPS.
- Passwords are stored as salted PBKDF2-SHA256 digests; sessions, verification codes and keys are stored only as digests.
- Data of different accounts is kept separate, and devices of different accounts cannot connect to each other.
- Verification codes and sign-ins are rate limited.

If there is a security incident, we will inform you and the authorities as the law requires.

## 6. Your rights
You can:
- see your email address and change your password in the settings;
- see and remove devices under “My devices”;
- close your account yourself. We then delete your account data, and backups are overwritten within 30 days;
- write to the address below to ask for access to, a copy, correction or deletion of your personal information, or to withdraw your consent. We handle requests within 15 working days.

## 7. Children
The Service is not meant for children under 14. If we find that we have collected information of a child by mistake, we delete it as soon as possible.

## 8. Changes to this policy
When we revise this policy we update the effective date. Major changes are announced in the app or on the website.

## 9. Contact
For questions about privacy, write to support@anypath.org.
