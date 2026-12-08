export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      activity_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          at: string
          details: NonNullable<Json>
          hash: string
          id: number
          intake_document_id: string | null
          prev_hash: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          at?: string
          details?: NonNullable<Json>
          hash?: string
          id?: number
          intake_document_id?: string | null
          prev_hash?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          at?: string
          details?: NonNullable<Json>
          hash?: string
          id?: number
          intake_document_id?: string | null
          prev_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activity_log_intake_document_id_fkey"
            columns: ["intake_document_id"]
            isOneToOne: false
            referencedRelation: "intake_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_calls: {
        Row: {
          at: string
          duration_ms: number | null
          error: string | null
          id: string
          input_tokens: number | null
          intake_document_id: string | null
          model: string
          output_tokens: number | null
          success: boolean
        }
        ComputedFields: never
        Insert: {
          at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          input_tokens?: number | null
          intake_document_id?: string | null
          model: string
          output_tokens?: number | null
          success: boolean
        }
        Update: {
          at?: string
          duration_ms?: number | null
          error?: string | null
          id?: string
          input_tokens?: number | null
          intake_document_id?: string | null
          model?: string
          output_tokens?: number | null
          success?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "ai_calls_intake_document_id_fkey"
            columns: ["intake_document_id"]
            isOneToOne: false
            referencedRelation: "intake_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_activity: {
        Row: {
          activity_type: string
          amount: number | null
          created_by: string | null
          customer_id: string
          id: string
          intake_document_id: string | null
          occurred_at: string
          sales_order_id: string | null
          summary: string
        }
        ComputedFields: never
        Insert: {
          activity_type?: string
          amount?: number | null
          created_by?: string | null
          customer_id: string
          id?: string
          intake_document_id?: string | null
          occurred_at?: string
          sales_order_id?: string | null
          summary: string
        }
        Update: {
          activity_type?: string
          amount?: number | null
          created_by?: string | null
          customer_id?: string
          id?: string
          intake_document_id?: string | null
          occurred_at?: string
          sales_order_id?: string | null
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_activity_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "crm_activity_intake_document_id_fkey"
            columns: ["intake_document_id"]
            isOneToOne: false
            referencedRelation: "intake_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_activity_sales_order_id_fkey"
            columns: ["sales_order_id"]
            isOneToOne: false
            referencedRelation: "erp_sales_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_folder_files: {
        Row: {
          copied_at: string | null
          created_at: string
          customer_id: string
          file_name: string
          folder: string
          id: string
          intake_document_id: string
          sales_order_id: string | null
          storage_bucket: string
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          copied_at?: string | null
          created_at?: string
          customer_id: string
          file_name: string
          folder: string
          id?: string
          intake_document_id: string
          sales_order_id?: string | null
          storage_bucket?: string
          storage_path: string
        }
        Update: {
          copied_at?: string | null
          created_at?: string
          customer_id?: string
          file_name?: string
          folder?: string
          id?: string
          intake_document_id?: string
          sales_order_id?: string | null
          storage_bucket?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_folder_files_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "customer_folder_files_intake_document_id_fkey"
            columns: ["intake_document_id"]
            isOneToOne: false
            referencedRelation: "intake_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_folder_files_sales_order_id_fkey"
            columns: ["sales_order_id"]
            isOneToOne: false
            referencedRelation: "erp_sales_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_part_xref: {
        Row: {
          customer_id: string
          customer_part_number: string
          our_part_number: string
        }
        ComputedFields: never
        Insert: {
          customer_id: string
          customer_part_number: string
          our_part_number: string
        }
        Update: {
          customer_id?: string
          customer_part_number?: string
          our_part_number?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_part_xref_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "customer_part_xref_our_part_number_fkey"
            columns: ["our_part_number"]
            isOneToOne: false
            referencedRelation: "parts"
            referencedColumns: ["part_number"]
          },
        ]
      }
      customers: {
        Row: {
          address: string | null
          buyer_email: string | null
          buyer_name: string | null
          buyer_phone: string | null
          city: string | null
          created_at: string
          customer_id: string
          folder: string
          name: string
          payment_terms: string | null
          province: string | null
          source: string
          tax_label: string
          tax_rate: number
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          buyer_email?: string | null
          buyer_name?: string | null
          buyer_phone?: string | null
          city?: string | null
          created_at?: string
          customer_id: string
          folder: string
          name: string
          payment_terms?: string | null
          province?: string | null
          source?: string
          tax_label: string
          tax_rate: number
        }
        Update: {
          address?: string | null
          buyer_email?: string | null
          buyer_name?: string | null
          buyer_phone?: string | null
          city?: string | null
          created_at?: string
          customer_id?: string
          folder?: string
          name?: string
          payment_terms?: string | null
          province?: string | null
          source?: string
          tax_label?: string
          tax_rate?: number
        }
        Relationships: []
      }
      erp_sales_order_lines: {
        Row: {
          customer_part_number: string | null
          description: string | null
          extended: number
          line_number: number
          list_price: number | null
          our_part_number: string
          qty: number
          sales_order_id: string
          unit_price: number
          uom: string | null
        }
        ComputedFields: never
        Insert: {
          customer_part_number?: string | null
          description?: string | null
          extended: number
          line_number: number
          list_price?: number | null
          our_part_number: string
          qty: number
          sales_order_id: string
          unit_price: number
          uom?: string | null
        }
        Update: {
          customer_part_number?: string | null
          description?: string | null
          extended?: number
          line_number?: number
          list_price?: number | null
          our_part_number?: string
          qty?: number
          sales_order_id?: string
          unit_price?: number
          uom?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "erp_sales_order_lines_our_part_number_fkey"
            columns: ["our_part_number"]
            isOneToOne: false
            referencedRelation: "parts"
            referencedColumns: ["part_number"]
          },
          {
            foreignKeyName: "erp_sales_order_lines_sales_order_id_fkey"
            columns: ["sales_order_id"]
            isOneToOne: false
            referencedRelation: "erp_sales_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      erp_sales_orders: {
        Row: {
          bill_to: string | null
          buyer_email: string | null
          buyer_name: string | null
          created_at: string
          created_by: string | null
          currency: string
          customer_id: string
          customer_po_number: string
          id: string
          intake_document_id: string
          payment_terms: string | null
          po_date: string | null
          required_date: string | null
          required_date_raw: string | null
          ship_to: string | null
          ship_to_raw: string | null
          so_number: string
          subtotal: number
          tax: number
          tax_label: string
          tax_rate: number
          total: number
        }
        ComputedFields: never
        Insert: {
          bill_to?: string | null
          buyer_email?: string | null
          buyer_name?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id: string
          customer_po_number: string
          id?: string
          intake_document_id: string
          payment_terms?: string | null
          po_date?: string | null
          required_date?: string | null
          required_date_raw?: string | null
          ship_to?: string | null
          ship_to_raw?: string | null
          so_number?: string
          subtotal: number
          tax: number
          tax_label: string
          tax_rate: number
          total: number
        }
        Update: {
          bill_to?: string | null
          buyer_email?: string | null
          buyer_name?: string | null
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id?: string
          customer_po_number?: string
          id?: string
          intake_document_id?: string
          payment_terms?: string | null
          po_date?: string | null
          required_date?: string | null
          required_date_raw?: string | null
          ship_to?: string | null
          ship_to_raw?: string | null
          so_number?: string
          subtotal?: number
          tax?: number
          tax_label?: string
          tax_rate?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "erp_sales_orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "erp_sales_orders_intake_document_id_fkey"
            columns: ["intake_document_id"]
            isOneToOne: true
            referencedRelation: "intake_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      intake_documents: {
        Row: {
          acknowledged_flags: NonNullable<Json>
          approved_at: string | null
          approved_by: string | null
          current_json: Json | null
          customer_id: string | null
          email_draft: Json | null
          error_message: string | null
          extracted_json: Json | null
          file_sha256: string | null
          flags: NonNullable<Json>
          id: string
          original_filename: string | null
          pdf_path: string | null
          po_number: string | null
          received_at: string
          reject_reason: string | null
          rejected_at: string | null
          rejected_by: string | null
          sender_email: string | null
          source: string
          status: string
          validated_json: Json | null
        }
        ComputedFields: never
        Insert: {
          acknowledged_flags?: NonNullable<Json>
          approved_at?: string | null
          approved_by?: string | null
          current_json?: Json | null
          customer_id?: string | null
          email_draft?: Json | null
          error_message?: string | null
          extracted_json?: Json | null
          file_sha256?: string | null
          flags?: NonNullable<Json>
          id?: string
          original_filename?: string | null
          pdf_path?: string | null
          po_number?: string | null
          received_at?: string
          reject_reason?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          sender_email?: string | null
          source: string
          status?: string
          validated_json?: Json | null
        }
        Update: {
          acknowledged_flags?: NonNullable<Json>
          approved_at?: string | null
          approved_by?: string | null
          current_json?: Json | null
          customer_id?: string | null
          email_draft?: Json | null
          error_message?: string | null
          extracted_json?: Json | null
          file_sha256?: string | null
          flags?: NonNullable<Json>
          id?: string
          original_filename?: string | null
          pdf_path?: string | null
          po_number?: string | null
          received_at?: string
          reject_reason?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          sender_email?: string | null
          source?: string
          status?: string
          validated_json?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "intake_documents_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["customer_id"]
          },
        ]
      }
      order_log: {
        Row: {
          approved_by: string | null
          approved_by_email: string | null
          customer_id: string
          customer_name: string
          customer_po_number: string
          id: string
          intake_document_id: string
          logged_at: string
          order_date: string
          required_date: string | null
          required_date_raw: string | null
          so_number: string
          subtotal: number
        }
        ComputedFields: never
        Insert: {
          approved_by?: string | null
          approved_by_email?: string | null
          customer_id: string
          customer_name: string
          customer_po_number: string
          id?: string
          intake_document_id: string
          logged_at?: string
          order_date?: string
          required_date?: string | null
          required_date_raw?: string | null
          so_number: string
          subtotal: number
        }
        Update: {
          approved_by?: string | null
          approved_by_email?: string | null
          customer_id?: string
          customer_name?: string
          customer_po_number?: string
          id?: string
          intake_document_id?: string
          logged_at?: string
          order_date?: string
          required_date?: string | null
          required_date_raw?: string | null
          so_number?: string
          subtotal?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_log_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "order_log_intake_document_id_fkey"
            columns: ["intake_document_id"]
            isOneToOne: true
            referencedRelation: "intake_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_log_so_number_fkey"
            columns: ["so_number"]
            isOneToOne: true
            referencedRelation: "erp_sales_orders"
            referencedColumns: ["so_number"]
          },
        ]
      }
      our_purchase_order_lines: {
        Row: {
          description: string
          line: number
          po_number: string
          qty: number
          unit_price_cad: number
          uom: string
        }
        ComputedFields: never
        Insert: {
          description: string
          line: number
          po_number: string
          qty: number
          unit_price_cad: number
          uom: string
        }
        Update: {
          description?: string
          line?: number
          po_number?: string
          qty?: number
          unit_price_cad?: number
          uom?: string
        }
        Relationships: [
          {
            foreignKeyName: "our_purchase_order_lines_po_number_fkey"
            columns: ["po_number"]
            isOneToOne: false
            referencedRelation: "our_purchase_orders"
            referencedColumns: ["po_number"]
          },
        ]
      }
      our_purchase_orders: {
        Row: {
          created_at: string
          po_number: string
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          po_number: string
          supplier_id: string
        }
        Update: {
          created_at?: string
          po_number?: string
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "our_purchase_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["supplier_id"]
          },
        ]
      }
      outbox_emails: {
        Row: {
          actual_to: string
          attempts: number
          body: string
          created_at: string
          error: string | null
          from_address: string | null
          id: string
          intake_document_id: string | null
          language: string
          original_to: string
          provider_id: string | null
          sales_order_id: string | null
          sent_at: string | null
          status: string
          subject: string
        }
        ComputedFields: never
        Insert: {
          actual_to: string
          attempts?: number
          body: string
          created_at?: string
          error?: string | null
          from_address?: string | null
          id?: string
          intake_document_id?: string | null
          language?: string
          original_to: string
          provider_id?: string | null
          sales_order_id?: string | null
          sent_at?: string | null
          status?: string
          subject: string
        }
        Update: {
          actual_to?: string
          attempts?: number
          body?: string
          created_at?: string
          error?: string | null
          from_address?: string | null
          id?: string
          intake_document_id?: string | null
          language?: string
          original_to?: string
          provider_id?: string | null
          sales_order_id?: string | null
          sent_at?: string | null
          status?: string
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "outbox_emails_intake_document_id_fkey"
            columns: ["intake_document_id"]
            isOneToOne: false
            referencedRelation: "intake_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "outbox_emails_sales_order_id_fkey"
            columns: ["sales_order_id"]
            isOneToOne: false
            referencedRelation: "erp_sales_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      parts: {
        Row: {
          created_at: string
          description: string
          list_price_cad: number
          part_number: string
          uom: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          list_price_cad: number
          part_number: string
          uom: string
        }
        Update: {
          created_at?: string
          description?: string
          list_price_cad?: number
          part_number?: string
          uom?: string
        }
        Relationships: []
      }
      suppliers: {
        Row: {
          address: string | null
          created_at: string
          email: string | null
          name: string
          supplier_id: string
          terms: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          email?: string | null
          name: string
          supplier_id: string
          terms?: string | null
        }
        Update: {
          address?: string | null
          created_at?: string
          email?: string | null
          name?: string
          supplier_id?: string
          terms?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      activity_log_row_hash: {
        Args: {
          p_action: string
          p_actor_email: string
          p_actor_id: string
          p_at: string
          p_details: Json
          p_id: number
          p_intake_document_id: string
          p_prev_hash: string
        }
        Returns: string
      }
      approve_order: { Args: { payload: Json }; Returns: Json }
      next_so_number: { Args: Record<PropertyKey, never>; Returns: string }
      reset_demo: { Args: Record<PropertyKey, never>; Returns: undefined }
      verify_activity_log_chain: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
