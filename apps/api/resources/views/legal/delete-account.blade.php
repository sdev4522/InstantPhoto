@extends('legal.layout')
@section('title', 'Delete your account')
@section('body')
<h1>Delete your TurantPhoto account</h1>
<p class="muted">अपना TurantPhoto अकाउंट डिलीट करें</p>

<h2>In the app (fastest)</h2>
<ol>
  <li>Open TurantPhoto → tap your profile picture (top right) → <strong>Settings</strong>.</li>
  <li>Scroll to the bottom and tap <strong>Delete account</strong>, then confirm.</li>
</ol>
<p class="muted">ऐप में: प्रोफाइल → Settings → सबसे नीचे "अकाउंट डिलीट करो"।</p>

<h2>Without the app</h2>
<p>Contact {!! $contact !!} from your registered mobile number and ask to delete your account. We verify the number and delete within 7 days.</p>

<h2>What is deleted</h2>
<ul>
  <li>Immediately: your name, shop name, city, mobile number, print history, support messages, printer reports and login sessions.</li>
  <li>Kept: payment and invoice records, detached from your name and number, for 8 years as required for GST and accounting. An anonymous install id is also kept, so free sheets are not given twice to the same phone.</li>
</ul>
@endsection
