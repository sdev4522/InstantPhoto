<?php

namespace App\Filament\Resources\PrintJobs\Tables;

use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Filters\SelectFilter;
use Filament\Tables\Table;

class PrintJobsTable
{
    public static function configure(Table $table): Table
    {
        return $table
            ->columns([
                TextColumn::make('id')->sortable(),
                TextColumn::make('user.mobile')->label('Mobile')->searchable(),
                TextColumn::make('count')->numeric(),
                TextColumn::make('sheets')->numeric(),
                TextColumn::make('paper')->badge(),
                TextColumn::make('size_preset'),
                TextColumn::make('status')->badge()
                    ->color(fn (string $state): string => match ($state) {
                        'done' => 'success',
                        'failed' => 'danger',
                        'printing' => 'info',
                        default => 'gray',
                    }),
                TextColumn::make('printer_name')->placeholder('—'),
                TextColumn::make('created_at')->dateTime()->sortable(),
            ])
            ->filters([
                SelectFilter::make('status')->options([
                    'queued' => 'Queued',
                    'printing' => 'Printing',
                    'done' => 'Done',
                    'failed' => 'Failed',
                ]),
                SelectFilter::make('paper')->options([
                    '4x6' => '4×6',
                    'a4' => 'A4',
                ]),
            ])
            ->defaultSort('id', 'desc');
    }
}
