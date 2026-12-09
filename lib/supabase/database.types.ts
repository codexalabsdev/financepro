import type { TransactionStatus, TransactionType } from '@/lib/finance'

type Table<Row, Insert, Update = Partial<Insert>> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: []
}

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  public: {
    Tables: {
      organizations: Table<
        { id: string; name: string; created_by: string },
        { id?: string; name: string; created_by?: string }
      >
      organization_members: Table<
        { organization_id: string; user_id: string; role: 'owner' | 'admin' | 'editor' | 'viewer' },
        { organization_id: string; user_id: string; role?: 'owner' | 'admin' | 'editor' | 'viewer' }
      >
      financial_accounts: Table<
        { id: string; organization_id: string; name: string; kind: 'checking' | 'savings' | 'cash' | 'credit_card' | 'investment' | 'other'; is_active: boolean },
        { id?: string; organization_id: string; name: string; kind?: 'checking' | 'savings' | 'cash' | 'credit_card' | 'investment' | 'other'; is_active?: boolean }
      >
      financial_categories: Table<
        { id: string; organization_id: string; parent_id: string | null; name: string; direction: 'income' | 'expense' | 'both' | 'investment' | 'transfer'; is_active: boolean },
        { id?: string; organization_id: string; parent_id?: string | null; name: string; direction: 'income' | 'expense' | 'both' | 'investment' | 'transfer'; is_active?: boolean }
      >
      financial_transactions: Table<
        {
          id: string
          organization_id: string
          transaction_type: TransactionType
          status: TransactionStatus
          description: string
          category_id: string | null
          account_id: string | null
          source_account_id: string | null
          destination_account_id: string | null
          transaction_date: string
          competence_date: string
          due_date: string | null
          gross_amount: number
          discount_amount: number
          tax_amount: number
          fee_amount: number
          total_amount: number
          cost_amount: number
          notes: string | null
          reverses_transaction_id: string | null
          replaced_by_transaction_id: string | null
          deleted_at: string | null
        },
        {
          id?: string
          organization_id: string
          transaction_type: TransactionType
          status?: TransactionStatus
          description: string
          category_id?: string | null
          account_id?: string | null
          source_account_id?: string | null
          destination_account_id?: string | null
          transaction_date: string
          competence_date: string
          due_date?: string | null
          gross_amount?: number
          discount_amount?: number
          tax_amount?: number
          fee_amount?: number
          total_amount: number
          cost_amount?: number
          notes?: string | null
          reverses_transaction_id?: string | null
          replaced_by_transaction_id?: string | null
        }
      >
      transaction_settlements: Table<
        {
          id: string
          organization_id: string
          transaction_id: string
          account_id: string
          settlement_kind: 'receipt' | 'payment' | 'refund' | 'reversal'
          amount: number
          settled_at: string
          reverses_settlement_id: string | null
        },
        {
          id?: string
          organization_id: string
          transaction_id: string
          account_id: string
          settlement_kind: 'receipt' | 'payment' | 'refund' | 'reversal'
          amount: number
          settled_at: string
          reverses_settlement_id?: string | null
        }
      >
      products_services: Table<
        {
          id: string
          organization_id: string
          name: string
          sku: string | null
          kind: 'product' | 'service'
          description: string | null
          unit_name: string
          default_sale_price: number
          default_purchase_cost: number
          track_inventory: boolean
          is_active: boolean
        },
        {
          id?: string
          organization_id: string
          name: string
          sku?: string | null
          kind: 'product' | 'service'
          description?: string | null
          unit_name?: string
          default_sale_price?: number
          default_purchase_cost?: number
          track_inventory?: boolean
          is_active?: boolean
        }
      >
      product_sale_options: Table<
        {
          id: string
          organization_id: string
          product_service_id: string
          quantity: number
          sale_price: number
          is_active: boolean
        },
        {
          id?: string
          organization_id: string
          product_service_id: string
          quantity: number
          sale_price: number
          is_active?: boolean
        }
      >
      commercial_documents: Table<
        {
          id: string
          organization_id: string
          transaction_id: string
          commercial_kind: 'purchase' | 'sale'
          counterparty_name: string | null
          document_number: string | null
          issued_at: string
        },
        {
          id?: string
          organization_id: string
          transaction_id: string
          commercial_kind: 'purchase' | 'sale'
          counterparty_name?: string | null
          document_number?: string | null
          issued_at: string
        }
      >
      commercial_document_items: Table<
        {
          id: string
          organization_id: string
          document_id: string
          line_number: number
          product_service_id: string | null
          description: string
          quantity: number
          unit_price: number
          discount_amount: number
          tax_amount: number
          unit_cost_snapshot: number
          line_total: number
        },
        {
          id?: string
          organization_id: string
          document_id: string
          line_number: number
          product_service_id?: string | null
          description: string
          quantity: number
          unit_price: number
          discount_amount?: number
          tax_amount?: number
          unit_cost_snapshot?: number
          line_total: number
        }
      >
      inventory_movements: Table<
        {
          id: string
          organization_id: string
          product_service_id: string
          commercial_item_id: string | null
          transaction_id: string | null
          movement_kind: string
          quantity_delta: number
          unit_cost: number
          occurred_at: string
          movement_sequence: number
        },
        {
          id?: string
          organization_id: string
          product_service_id: string
          commercial_item_id?: string | null
          transaction_id?: string | null
          movement_kind: string
          quantity_delta: number
          unit_cost?: number
          occurred_at: string
        }
      >
      employees: Table<
        {
          id: string
          organization_id: string
          name: string
          job_title: string | null
          monthly_salary: number
          hire_date: string | null
          payment_day: number | null
          payment_frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual'
          is_active: boolean
          notes: string | null
        },
        {
          id?: string
          organization_id: string
          name: string
          job_title?: string | null
          monthly_salary?: number
          hire_date?: string | null
          payment_day?: number | null
          payment_frequency?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual'
          is_active?: boolean
          notes?: string | null
        }
      >
      employee_payroll_records: Table<
        {
          id: string
          organization_id: string
          employee_id: string
          financial_transaction_id: string
          period_start: string
          base_amount: number
          additions: number
          deductions: number
          net_amount: number
          created_at: string
          deleted_at: string | null
        },
        {
          id?: string
          organization_id: string
          employee_id: string
          financial_transaction_id: string
          period_start: string
          base_amount: number
          additions?: number
          deductions?: number
          net_amount: number
          deleted_at?: string | null
        }
      >
      recurring_transactions: Table<
        {
          id: string
          organization_id: string
          template_transaction_id: string
          frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual'
          interval_count: number
          starts_on: string
          ends_on: string | null
          next_occurrence_on: string
          is_active: boolean
        },
        {
          id?: string
          organization_id: string
          template_transaction_id: string
          frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual'
          interval_count?: number
          starts_on: string
          ends_on?: string | null
          next_occurrence_on: string
          is_active?: boolean
        }
      >
    }
    Views: Record<string, never>
    Functions: {
      create_organization: { Args: { organization_name: string }; Returns: string }
      create_commercial_transaction: {
        Args: {
          target_organization_id: string
          target_transaction_type: 'purchase' | 'sale'
          target_description: string
          target_transaction_date: string
          target_competence_date: string
          target_due_date: string | null
          target_category_id: string | null
          target_account_id: string | null
          target_counterparty_name: string | null
          target_document_number: string | null
          target_notes: string | null
          target_items: Json
        }
        Returns: string
      }
      create_commercial_transaction_with_fee: {
        Args: {
          target_organization_id: string
          target_transaction_type: 'purchase' | 'sale'
          target_description: string
          target_transaction_date: string
          target_competence_date: string
          target_due_date: string | null
          target_category_id: string | null
          target_account_id: string | null
          target_counterparty_name: string | null
          target_document_number: string | null
          target_notes: string | null
          target_items: Json
          target_fee_amount: number
        }
        Returns: string
      }
      replace_pending_commercial_transaction: {
        Args: {
          target_organization_id: string
          target_transaction_id: string
          target_transaction_type: 'purchase' | 'sale'
          target_description: string
          target_transaction_date: string
          target_competence_date: string
          target_due_date: string | null
          target_category_id: string | null
          target_account_id: string | null
          target_counterparty_name: string | null
          target_document_number: string | null
          target_notes: string | null
          target_items: Json
        }
        Returns: string
      }
      replace_pending_commercial_transaction_with_fee: {
        Args: {
          target_organization_id: string
          target_transaction_id: string
          target_transaction_type: 'purchase' | 'sale'
          target_description: string
          target_transaction_date: string
          target_competence_date: string
          target_due_date: string | null
          target_category_id: string | null
          target_account_id: string | null
          target_counterparty_name: string | null
          target_document_number: string | null
          target_notes: string | null
          target_items: Json
          target_fee_amount: number
        }
        Returns: string
      }
      create_employee_payroll_transaction: {
        Args: {
          target_organization_id: string
          target_employee_id: string
          target_period: string
          target_additions: number
          target_deductions: number
          target_account_id: string | null
          target_payment_date: string | null
        }
        Returns: string
      }
      delete_financial_transaction: {
        Args: {
          target_organization_id: string
          target_transaction_id: string
        }
        Returns: undefined
      }
      reverse_transaction_settlements: {
        Args: {
          target_organization_id: string
          target_transaction_id: string
        }
        Returns: number
      }
      set_product_stock_at_date: {
        Args: {
          target_organization_id: string
          target_product_service_id: string
          target_stock_quantity: number
          target_occurred_at: string
          target_use_current_time: boolean
        }
        Returns: undefined
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
