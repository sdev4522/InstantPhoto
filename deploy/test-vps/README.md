# Test server on a VPS: admin Console + Expo dev server

Runs in Docker on any Ubuntu/Debian VPS (2 GB RAM or more). The Windows Helper stays on the shop PC: the phone sends the
sheet to it over the shop Wi-Fi, never through the VPS.

```bash
sudo ./setup.sh        # start, or update after git pull
sudo ./setup.sh otp    # latest login OTP
sudo ./setup.sh info   # links, admin login, Expo QR
sudo ./setup.sh logs
sudo ./setup.sh stop   # data is kept
```

- Open TCP ports: 80, 443, 8081 (and 8000 if another site already uses 80/443; the script then uses http on 8000).
- Default address is `https://<ip-with-dashes>.sslip.io`. Own domain on the first run: `sudo DOMAIN=test.example.in ./setup.sh`.
- Settings and the generated admin password are in `.env` (git-ignored). Delete it to configure again.
- **Test only:** payments are stubbed, and anyone who can reach port 8081 can download the app's source. Run
  `stop` when you are done, or allow 8081 only from your own IP.
