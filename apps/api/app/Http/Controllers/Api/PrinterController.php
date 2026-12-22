<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PrinterReport;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** Printer telemetry from the phone (metadata only) → admin "Printers" compatibility matrix. */
class PrinterController extends Controller
{
    public function report(Request $request): Response
    {
        $v = $request->validate([
            'profile_id' => ['required', 'string', 'max:64'],
            'route' => ['required', 'in:ipp,helper,system'],
            'printer_model' => ['nullable', 'string', 'max:160'],
            'paper' => ['nullable', 'in:4x6,a4'],
            'scale_correction' => ['nullable', 'numeric', 'between:0.8,1.2'],
            'offset_x_mm' => ['nullable', 'numeric', 'between:-20,20'],
            'offset_y_mm' => ['nullable', 'numeric', 'between:-20,20'],
            'calibrated_at' => ['nullable', 'date'],
            'helper_version' => ['nullable', 'string', 'max:32'],
            'ok_jobs' => ['nullable', 'integer', 'min:0'],
            'failed_jobs' => ['nullable', 'integer', 'min:0'],
            'last_error' => ['nullable', 'string', 'max:48'],
        ]);

        PrinterReport::query()->updateOrCreate(
            ['user_id' => $request->user()->id, 'profile_id' => $v['profile_id']],
            collect($v)->except('profile_id')->all(),
        );

        return response()->noContent();
    }
}
