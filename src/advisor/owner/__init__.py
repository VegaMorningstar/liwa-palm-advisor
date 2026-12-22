"""The owner app: a login-only dashboard for farm owners, installable on a phone (PWA), served by the bot's server.

Workers use WhatsApp (and SMS later). The owner of a farm sees, for his farm only:
  - the farm: fields, the satellite state of each, the water readings sent in;
  - the watering advice the bot gave his workers;
  - the weather and heat warnings his workers get, and those coming;
  - a chat with the same bot, for his own farm (no WhatsApp needed).
The public Liwa map stays on the website for everyone.

PRIVACY (UAE Federal Decree-Law 45/2021 on personal data, applied by design; to be reviewed by a lawyer before real farms):
  - Data minimisation: an owner account is a login name and a scrypt password hash, nothing else. Workers are known by a
    salted hash of their number; the number itself sits only in `contacts`, used to reply, deleted on STOP.
  - No health data and no names, emails or ID numbers are asked for or kept.
  - Purpose and access: an owner sees only his own farm, chosen by his session, never by the request; nothing he is
    sent names a worker or carries a number.
  - Security: sessions are random tokens stored hashed, 12 hours, in an HttpOnly, SameSite=Strict cookie (Secure over HTTPS);
    five wrong passwords lock a login for 15 minutes; every POST must carry the X-Owner header (no cross-site posts).
"""
