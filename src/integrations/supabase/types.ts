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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          entity: string
          entity_id: string | null
          id: string
          meta: Json
          workspace_id: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          entity: string
          entity_id?: string | null
          id?: string
          meta?: Json
          workspace_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          entity?: string
          entity_id?: string | null
          id?: string
          meta?: Json
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      clients: {
        Row: {
          created_at: string
          created_by: string | null
          gstin: string | null
          id: string
          name: string
          notes: string | null
          pan: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          gstin?: string | null
          id?: string
          name: string
          notes?: string | null
          pan?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          gstin?: string | null
          id?: string
          name?: string
          notes?: string | null
          pan?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "clients_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      column_mappings: {
        Row: {
          data_type: string
          id: string
          options: Json
          reconciliation_id: string
          role: string
          side: string
          source_column: string
        }
        Insert: {
          data_type?: string
          id?: string
          options?: Json
          reconciliation_id: string
          role: string
          side: string
          source_column: string
        }
        Update: {
          data_type?: string
          id?: string
          options?: Json
          reconciliation_id?: string
          role?: string
          side?: string
          source_column?: string
        }
        Relationships: [
          {
            foreignKeyName: "column_mappings_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      dataset_rows: {
        Row: {
          data: Json
          dataset_id: string
          id: string
          row_index: number
        }
        Insert: {
          data: Json
          dataset_id: string
          id?: string
          row_index: number
        }
        Update: {
          data?: Json
          dataset_id?: string
          id?: string
          row_index?: number
        }
        Relationships: [
          {
            foreignKeyName: "dataset_rows_dataset_id_fkey"
            columns: ["dataset_id"]
            isOneToOne: false
            referencedRelation: "datasets"
            referencedColumns: ["id"]
          },
        ]
      }
      datasets: {
        Row: {
          columns: Json
          created_at: string
          id: string
          reconciliation_id: string
          row_count: number
          side: string
          source_name: string | null
          source_type: string | null
        }
        Insert: {
          columns?: Json
          created_at?: string
          id?: string
          reconciliation_id: string
          row_count?: number
          side: string
          source_name?: string | null
          source_type?: string | null
        }
        Update: {
          columns?: Json
          created_at?: string
          id?: string
          reconciliation_id?: string
          row_count?: number
          side?: string
          source_name?: string | null
          source_type?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "datasets_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      mapping_templates: {
        Row: {
          created_at: string
          created_by: string | null
          header_signature: string
          id: string
          mapping: Json
          name: string
          profile: Database["public"]["Enums"]["recon_profile"]
          side: string
          tolerances: Json
          updated_at: string
          use_count: number
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          header_signature?: string
          id?: string
          mapping?: Json
          name: string
          profile?: Database["public"]["Enums"]["recon_profile"]
          side?: string
          tolerances?: Json
          updated_at?: string
          use_count?: number
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          header_signature?: string
          id?: string
          mapping?: Json
          name?: string
          profile?: Database["public"]["Enums"]["recon_profile"]
          side?: string
          tolerances?: Json
          updated_at?: string
          use_count?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "mapping_templates_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      matches: {
        Row: {
          a_row_ids: string[]
          b_row_ids: string[]
          confidence: number
          created_at: string
          decided_at: string | null
          decided_by: string | null
          diff: Json
          id: string
          note: string | null
          reason: string | null
          reconciliation_id: string
          status: Database["public"]["Enums"]["match_status"]
        }
        Insert: {
          a_row_ids?: string[]
          b_row_ids?: string[]
          confidence?: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          diff?: Json
          id?: string
          note?: string | null
          reason?: string | null
          reconciliation_id: string
          status: Database["public"]["Enums"]["match_status"]
        }
        Update: {
          a_row_ids?: string[]
          b_row_ids?: string[]
          confidence?: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          diff?: Json
          id?: string
          note?: string | null
          reason?: string | null
          reconciliation_id?: string
          status?: Database["public"]["Enums"]["match_status"]
        }
        Relationships: [
          {
            foreignKeyName: "matches_reconciliation_id_fkey"
            columns: ["reconciliation_id"]
            isOneToOne: false
            referencedRelation: "reconciliations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          email: string | null
          id: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
        }
        Relationships: []
      }
      recon_rules: {
        Row: {
          created_at: string
          created_by: string | null
          hits: number
          id: string
          payload: Json
          profile: Database["public"]["Enums"]["recon_profile"] | null
          rule_type: string
          scope: Database["public"]["Enums"]["rule_scope"]
          scope_id: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          hits?: number
          id?: string
          payload?: Json
          profile?: Database["public"]["Enums"]["recon_profile"] | null
          rule_type: string
          scope?: Database["public"]["Enums"]["rule_scope"]
          scope_id?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          hits?: number
          id?: string
          payload?: Json
          profile?: Database["public"]["Enums"]["recon_profile"] | null
          rule_type?: string
          scope?: Database["public"]["Enums"]["rule_scope"]
          scope_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recon_rules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      reconciliations: {
        Row: {
          client_id: string | null
          config: Json
          created_at: string
          created_by: string | null
          id: string
          name: string
          period_from: string | null
          period_to: string | null
          profile: Database["public"]["Enums"]["recon_profile"]
          source_a_label: string | null
          source_b_label: string | null
          status: Database["public"]["Enums"]["recon_status"]
          summary: Json
          updated_at: string
          workspace_id: string
        }
        Insert: {
          client_id?: string | null
          config?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          period_from?: string | null
          period_to?: string | null
          profile?: Database["public"]["Enums"]["recon_profile"]
          source_a_label?: string | null
          source_b_label?: string | null
          status?: Database["public"]["Enums"]["recon_status"]
          summary?: Json
          updated_at?: string
          workspace_id: string
        }
        Update: {
          client_id?: string | null
          config?: Json
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          period_from?: string | null
          period_to?: string | null
          profile?: Database["public"]["Enums"]["recon_profile"]
          source_a_label?: string | null
          source_b_label?: string | null
          status?: Database["public"]["Enums"]["recon_status"]
          summary?: Json
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reconciliations_client_id_fkey"
            columns: ["client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reconciliations_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_members: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["workspace_role"]
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["workspace_role"]
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["workspace_role"]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          id: string
          name: string
          owner_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          owner_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          owner_id?: string
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      is_workspace_member: {
        Args: { _user_id: string; _workspace_id: string }
        Returns: boolean
      }
      workspace_role_of: {
        Args: { _user_id: string; _workspace_id: string }
        Returns: Database["public"]["Enums"]["workspace_role"]
      }
    }
    Enums: {
      match_status:
        | "matched"
        | "partial"
        | "suggested"
        | "only_a"
        | "only_b"
        | "ignored"
        | "manual"
      recon_profile:
        | "universal"
        | "gstr2b_purchase"
        | "gstr1_sales"
        | "ais_books"
        | "tds26as_books"
        | "bank_cashbook"
        | "party_ledger"
      recon_status:
        | "draft"
        | "mapping"
        | "running"
        | "review"
        | "completed"
        | "archived"
      rule_scope: "global" | "workspace" | "client" | "counterparty"
      workspace_role: "owner" | "admin" | "manager" | "staff" | "viewer"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      match_status: [
        "matched",
        "partial",
        "suggested",
        "only_a",
        "only_b",
        "ignored",
        "manual",
      ],
      recon_profile: [
        "universal",
        "gstr2b_purchase",
        "gstr1_sales",
        "ais_books",
        "tds26as_books",
        "bank_cashbook",
        "party_ledger",
      ],
      recon_status: [
        "draft",
        "mapping",
        "running",
        "review",
        "completed",
        "archived",
      ],
      rule_scope: ["global", "workspace", "client", "counterparty"],
      workspace_role: ["owner", "admin", "manager", "staff", "viewer"],
    },
  },
} as const
