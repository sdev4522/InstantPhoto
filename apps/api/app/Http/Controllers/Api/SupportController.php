<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\SupportTicket;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SupportController extends Controller
{
    /** The shop's own tickets with Console replies (newest first). */
    public function index(Request $request): JsonResponse
    {
        return response()->json([
            'tickets' => $request->user()->supportTickets()->latest('id')->limit(30)->get(['id', 'message', 'status', 'reply', 'created_at', 'updated_at']),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'message' => ['required', 'string', 'min:5', 'max:2000'],
        ]);

        $ticket = SupportTicket::query()->create([
            'user_id' => $request->user()->id,
            'message' => $validated['message'],
            'status' => 'open',
        ]);

        return response()->json([
            'ok' => true,
            'ticket' => $ticket,
        ], 201);
    }
}
