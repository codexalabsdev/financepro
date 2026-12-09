-- Extensões e tipos centrais do Finora. Aplicação manual; nunca executado pelo app.
create extension if not exists pgcrypto;

create type public.transaction_type as enum (
  'income', 'expense', 'purchase', 'sale', 'operating_cost', 'tax',
  'investment_application', 'investment_contribution', 'capital_contribution', 'investment_redemption', 'investment_income',
  'transfer', 'adjustment', 'refund', 'reversal'
);
create type public.transaction_status as enum (
  'pending', 'partially_settled', 'settled', 'overdue', 'cancelled', 'reversed'
);
create type public.account_kind as enum (
  'checking', 'savings', 'cash', 'credit_card', 'investment', 'other'
);
create type public.settlement_kind as enum ('receipt', 'payment', 'refund', 'reversal');
create type public.product_kind as enum ('product', 'service');
create type public.commercial_kind as enum ('purchase', 'sale');
create type public.investment_event_kind as enum ('application', 'contribution', 'redemption', 'yield', 'fee', 'adjustment');
