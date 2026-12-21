<?php

namespace App\Filament\Resources\PrintJobs;

use App\Filament\Resources\PrintJobs\Pages\ListPrintJobs;
use App\Filament\Resources\PrintJobs\Tables\PrintJobsTable;
use App\Models\PrintJob;
use BackedEnum;
use Filament\Resources\Resource;
use Filament\Support\Icons\Heroicon;
use Filament\Tables\Table;

class PrintJobResource extends Resource
{
    protected static ?string $model = PrintJob::class;

    protected static string|BackedEnum|null $navigationIcon = Heroicon::OutlinedPrinter;

    protected static ?string $navigationLabel = 'Print Jobs';

    public static function canAccess(): bool
    {
        return auth('admin')->user()?->isSuperAdmin() ?? false;
    }

    public static function canCreate(): bool
    {
        return false;
    }

    public static function table(Table $table): Table
    {
        return PrintJobsTable::configure($table);
    }

    public static function getPages(): array
    {
        return [
            'index' => ListPrintJobs::route('/'),
        ];
    }
}
