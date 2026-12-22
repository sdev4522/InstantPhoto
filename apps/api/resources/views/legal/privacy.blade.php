@extends('legal.layout')
@section('title', 'Privacy policy')
@section('body')
<h1>Privacy policy</h1>
<p class="muted">Last updated {{ $updated }}. Applies to the TurantPhoto Android/iOS app, the TurantPhoto PC Helper and turantphoto.in.</p>

<div class="box"><strong>Short version:</strong> customer photos never leave the shop. They are processed and printed on the operator's phone and the shop's own PC/printer. We store the operator's account details and print counts, nothing more.</div>

<h2>What we collect</h2>
<ul>
  <li><strong>Account:</strong> mobile number (for OTP login), and optionally your name, shop name, city and state.</li>
  <li><strong>Device:</strong> an app-generated install id, platform, app version and a push notification token. Used to prevent free-quota abuse and to send service messages.</li>
  <li><strong>Usage:</strong> print metadata: number of photos and sheets, paper size, time, print route, printer model and error codes. Used for quota, billing and printer compatibility.</li>
  <li><strong>Payments:</strong> plan, amount, status and invoice number. Card/UPI details are handled by Google Play or Razorpay, never by us.</li>
  <li><strong>Support:</strong> messages you send us.</li>
</ul>

<h2>What we do not collect</h2>
<ul>
  <li>Customer photos, print files or faces: they stay on your phone and are deleted from the app cache after printing.</li>
  <li>Location, contacts, microphone or your photo library. Photos you pick are opened through the system photo picker one at a time.</li>
  <li>IP addresses of your printer or PC: these are used only on your local Wi-Fi.</li>
</ul>

<h2>How we use it</h2>
<p>To log you in, count free and paid sheets, process subscriptions, provide support, improve printer compatibility and keep the service secure. We do not sell data and do not show ads.</p>

<h2>Sharing</h2>
<p>Only with service providers that run the service for us (hosting, SMS for OTP, Google Play Billing / Razorpay, push notifications), under contract, and when required by Indian law.</p>

<h2>Security and retention</h2>
<p>Data is sent over HTTPS. Login tokens are stored in the phone's secure keystore. Account data is kept while your account is active. Payment records are kept for 8 years as required for GST and accounting.</p>

<h2>Your rights</h2>
<p>You can view and edit your profile in the app, and <a href="{{ url('/delete-account') }}">delete your account</a> at any time. For any request or grievance, contact {!! $contact !!}. We respond within 30 days, as per the Digital Personal Data Protection Act, 2023.</p>

<h2>Children</h2>
<p>TurantPhoto is a business tool for shop operators and is not directed at children under 18.</p>
@endsection
