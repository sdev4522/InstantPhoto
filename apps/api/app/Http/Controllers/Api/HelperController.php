<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class HelperController extends Controller
{
    /**
     * Obsolete: pairing is LAN-only between phone and PC Helper (one-time token, device token hashed on the PC).
     * The server never sees Helper tokens (pc-helper-build-spec.md §5.1).
     */
    public function pair(Request $request): JsonResponse
    {
        return response()->json([
            'message' => 'Helper pairing happens on the LAN between the phone and the PC Helper; the server is not involved.',
            'error' => 'gone',
        ], 410);
    }
}
