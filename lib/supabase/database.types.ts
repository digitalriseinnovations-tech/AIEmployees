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
      ai_conversation_messages: {
        Row: {
          business_id: string
          content: string
          conversation_id: string
          created_at: string
          id: string
          role: string
          tool_debug: Json | null
          tool_name: string | null
        }
        Insert: {
          business_id: string
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          role: string
          tool_debug?: Json | null
          tool_name?: string | null
        }
        Update: {
          business_id?: string
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          role?: string
          tool_debug?: Json | null
          tool_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_conversation_messages_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_conversation_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "ai_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_conversations: {
        Row: {
          appointment_id: string | null
          business_id: string
          channel: string
          created_at: string
          current_intent: string | null
          escalation_reason: string | null
          gathered_fields: Json
          id: string
          last_offered_slots: Json
          last_tool_call: string | null
          last_tool_result_summary: string | null
          status: string
          turn_count: number
          updated_at: string
        }
        Insert: {
          appointment_id?: string | null
          business_id: string
          channel?: string
          created_at?: string
          current_intent?: string | null
          escalation_reason?: string | null
          gathered_fields?: Json
          id?: string
          last_offered_slots?: Json
          last_tool_call?: string | null
          last_tool_result_summary?: string | null
          status?: string
          turn_count?: number
          updated_at?: string
        }
        Update: {
          appointment_id?: string | null
          business_id?: string
          channel?: string
          created_at?: string
          current_intent?: string | null
          escalation_reason?: string | null
          gathered_fields?: Json
          id?: string
          last_offered_slots?: Json
          last_tool_call?: string | null
          last_tool_result_summary?: string | null
          status?: string
          turn_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_conversations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      appointment_events: {
        Row: {
          actor_id: string | null
          actor_type: string
          appointment_id: string
          business_id: string
          correlation_id: string | null
          created_at: string
          event_type: string
          id: string
          previous_ends_at: string | null
          previous_starts_at: string | null
          reason: string | null
        }
        Insert: {
          actor_id?: string | null
          actor_type: string
          appointment_id: string
          business_id: string
          correlation_id?: string | null
          created_at?: string
          event_type: string
          id?: string
          previous_ends_at?: string | null
          previous_starts_at?: string | null
          reason?: string | null
        }
        Update: {
          actor_id?: string | null
          actor_type?: string
          appointment_id?: string
          business_id?: string
          correlation_id?: string | null
          created_at?: string
          event_type?: string
          id?: string
          previous_ends_at?: string | null
          previous_starts_at?: string | null
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "appointment_events_appointment_fk"
            columns: ["business_id", "appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["business_id", "id"]
          },
          {
            foreignKeyName: "appointment_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      appointments: {
        Row: {
          access_token: string | null
          business_id: string
          contact_id: string | null
          created_at: string
          ends_at: string
          held_until: string | null
          id: string
          lead_id: string | null
          location_id: string
          notes: string | null
          patient_type: string | null
          resource_id: string
          service_id: string
          source_channel: string
          source_conversation_id: string | null
          starts_at: string
          status: string
          updated_at: string
        }
        Insert: {
          access_token?: string | null
          business_id: string
          contact_id?: string | null
          created_at?: string
          ends_at: string
          held_until?: string | null
          id?: string
          lead_id?: string | null
          location_id: string
          notes?: string | null
          patient_type?: string | null
          resource_id: string
          service_id: string
          source_channel: string
          source_conversation_id?: string | null
          starts_at: string
          status: string
          updated_at?: string
        }
        Update: {
          access_token?: string | null
          business_id?: string
          contact_id?: string | null
          created_at?: string
          ends_at?: string
          held_until?: string | null
          id?: string
          lead_id?: string | null
          location_id?: string
          notes?: string | null
          patient_type?: string | null
          resource_id?: string
          service_id?: string
          source_channel?: string
          source_conversation_id?: string | null
          starts_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointments_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_contact_fk"
            columns: ["business_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["business_id", "id"]
          },
          {
            foreignKeyName: "appointments_location_fk"
            columns: ["business_id", "location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["business_id", "id"]
          },
          {
            foreignKeyName: "appointments_resource_fk"
            columns: ["business_id", "resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["business_id", "id"]
          },
          {
            foreignKeyName: "appointments_service_fk"
            columns: ["business_id", "service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["business_id", "id"]
          },
        ]
      }
      audit_events: {
        Row: {
          actor_user_id: string | null
          business_id: string | null
          created_at: string
          event_type: string
          id: string
          metadata: Json
        }
        Insert: {
          actor_user_id?: string | null
          business_id?: string | null
          created_at?: string
          event_type: string
          id?: string
          metadata?: Json
        }
        Update: {
          actor_user_id?: string | null
          business_id?: string | null
          created_at?: string
          event_type?: string
          id?: string
          metadata?: Json
        }
        Relationships: [
          {
            foreignKeyName: "audit_events_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      availability_overrides: {
        Row: {
          business_id: string
          created_at: string
          ends_at: string
          id: string
          override_type: string
          reason: string | null
          resource_id: string
          starts_at: string
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          ends_at: string
          id?: string
          override_type: string
          reason?: string | null
          resource_id: string
          starts_at: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          ends_at?: string
          id?: string
          override_type?: string
          reason?: string | null
          resource_id?: string
          starts_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "availability_overrides_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "availability_overrides_resource_fk"
            columns: ["business_id", "resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["business_id", "id"]
          },
        ]
      }
      availability_rules: {
        Row: {
          business_id: string
          created_at: string
          day_of_week: number
          end_time: string
          id: string
          resource_id: string
          start_time: string
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          day_of_week: number
          end_time: string
          id?: string
          resource_id: string
          start_time: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          day_of_week?: number
          end_time?: string
          id?: string
          resource_id?: string
          start_time?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "availability_rules_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "availability_rules_resource_fk"
            columns: ["business_id", "resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["business_id", "id"]
          },
        ]
      }
      business_memberships: {
        Row: {
          business_id: string
          created_at: string
          id: string
          invited_by: string | null
          joined_at: string | null
          role: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          invited_by?: string | null
          joined_at?: string | null
          role: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          invited_by?: string | null
          joined_at?: string | null
          role?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_memberships_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          country: string | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          logo_url: string | null
          name: string
          slug: string
          status: string
          timezone: string
          updated_at: string
        }
        Insert: {
          country?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          logo_url?: string | null
          name: string
          slug: string
          status?: string
          timezone: string
          updated_at?: string
        }
        Update: {
          country?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          slug?: string
          status?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      contacts: {
        Row: {
          business_id: string
          created_at: string
          email: string | null
          id: string
          name: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          email?: string | null
          id?: string
          name: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          email?: string | null
          id?: string
          name?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contacts_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      locations: {
        Row: {
          address: string | null
          business_id: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          phone: string | null
          timezone: string
          updated_at: string
        }
        Insert: {
          address?: string | null
          business_id: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          phone?: string | null
          timezone: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          business_id?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          phone?: string | null
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "locations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_jobs: {
        Row: {
          appointment_id: string
          attempt_count: number
          business_id: string
          channel: string
          correlation_id: string | null
          created_at: string
          id: string
          notification_type: string
          provider_message_id: string | null
          recipient_contact_id: string
          sent_at: string | null
          status: string
          updated_at: string
        }
        Insert: {
          appointment_id: string
          attempt_count?: number
          business_id: string
          channel: string
          correlation_id?: string | null
          created_at?: string
          id?: string
          notification_type: string
          provider_message_id?: string | null
          recipient_contact_id: string
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          appointment_id?: string
          attempt_count?: number
          business_id?: string
          channel?: string
          correlation_id?: string | null
          created_at?: string
          id?: string
          notification_type?: string
          provider_message_id?: string | null
          recipient_contact_id?: string
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_jobs_appointment_fk"
            columns: ["business_id", "appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["business_id", "id"]
          },
          {
            foreignKeyName: "notification_jobs_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_jobs_contact_fk"
            columns: ["business_id", "recipient_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["business_id", "id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          full_name: string | null
          id: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          full_name?: string | null
          id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          full_name?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      resource_services: {
        Row: {
          business_id: string
          created_at: string
          id: string
          resource_id: string
          service_id: string
          updated_at: string
        }
        Insert: {
          business_id: string
          created_at?: string
          id?: string
          resource_id: string
          service_id: string
          updated_at?: string
        }
        Update: {
          business_id?: string
          created_at?: string
          id?: string
          resource_id?: string
          service_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "resource_services_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resource_services_resource_fk"
            columns: ["business_id", "resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["business_id", "id"]
          },
          {
            foreignKeyName: "resource_services_service_fk"
            columns: ["business_id", "service_id"]
            isOneToOne: false
            referencedRelation: "services"
            referencedColumns: ["business_id", "id"]
          },
        ]
      }
      resources: {
        Row: {
          areas_of_focus: string[] | null
          bio: string | null
          business_id: string
          created_at: string
          id: string
          is_active: boolean
          languages: string[] | null
          linked_user_id: string | null
          location_id: string
          name: string
          photo_url: string | null
          qualifications: string[] | null
          resource_type: string
          specialty: string | null
          title: string | null
          updated_at: string
        }
        Insert: {
          areas_of_focus?: string[] | null
          bio?: string | null
          business_id: string
          created_at?: string
          id?: string
          is_active?: boolean
          languages?: string[] | null
          linked_user_id?: string | null
          location_id: string
          name: string
          photo_url?: string | null
          qualifications?: string[] | null
          resource_type: string
          specialty?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          areas_of_focus?: string[] | null
          bio?: string | null
          business_id?: string
          created_at?: string
          id?: string
          is_active?: boolean
          languages?: string[] | null
          linked_user_id?: string | null
          location_id?: string
          name?: string
          photo_url?: string | null
          qualifications?: string[] | null
          resource_type?: string
          specialty?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "resources_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resources_location_fk"
            columns: ["business_id", "location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["business_id", "id"]
          },
        ]
      }
      services: {
        Row: {
          buffer_after_minutes: number
          buffer_before_minutes: number
          business_id: string
          created_at: string
          description: string | null
          duration_minutes: number
          id: string
          is_active: boolean
          location_id: string
          name: string
          updated_at: string
        }
        Insert: {
          buffer_after_minutes?: number
          buffer_before_minutes?: number
          business_id: string
          created_at?: string
          description?: string | null
          duration_minutes: number
          id?: string
          is_active?: boolean
          location_id: string
          name: string
          updated_at?: string
        }
        Update: {
          buffer_after_minutes?: number
          buffer_before_minutes?: number
          business_id?: string
          created_at?: string
          description?: string | null
          duration_minutes?: number
          id?: string
          is_active?: boolean
          location_id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "services_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "services_location_fk"
            columns: ["business_id", "location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["business_id", "id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      cancel_appointment: {
        Args: {
          p_appointment_id: string
          p_correlation_id?: string
          p_reason?: string
        }
        Returns: {
          appointment_id: string
          correlation_id: string
          status: string
        }[]
      }
      confirm_appointment_hold: {
        Args: {
          p_appointment_id: string
          p_contact_id: string
          p_correlation_id?: string
        }
        Returns: {
          appointment_id: string
          correlation_id: string
          status: string
        }[]
      }
      create_business_with_owner: {
        Args: { p_name: string; p_timezone?: string }
        Returns: {
          business_id: string
          membership_id: string
          slug: string
        }[]
      }
      hold_appointment_slot: {
        Args: {
          p_business_id: string
          p_correlation_id?: string
          p_hold_minutes?: number
          p_notes?: string
          p_patient_type?: string
          p_resource_id: string
          p_service_id: string
          p_source_channel?: string
          p_starts_at: string
        }
        Returns: {
          appointment_id: string
          conflict: boolean
          correlation_id: string
          held_until: string
        }[]
      }
      is_active_business_member: {
        Args: { p_business_id: string; p_user_id: string }
        Returns: boolean
      }
      is_business_member:
        | {
            Args: { allowed_statuses?: string[]; target_business_id: string }
            Returns: boolean
          }
        | {
            Args: {
              allowed_roles: string[]
              allowed_statuses: string[]
              target_business_id: string
            }
            Returns: boolean
          }
      list_business_members_for_linking: {
        Args: { p_business_id: string }
        Returns: {
          full_name: string
          user_id: string
        }[]
      }
      log_audit_event: {
        Args: {
          p_business_id?: string
          p_event_type: string
          p_metadata?: Json
        }
        Returns: string
      }
      mark_appointment_completed: {
        Args: { p_appointment_id: string; p_correlation_id?: string }
        Returns: {
          appointment_id: string
          correlation_id: string
          status: string
        }[]
      }
      mark_appointment_no_show: {
        Args: { p_appointment_id: string; p_correlation_id?: string }
        Returns: {
          appointment_id: string
          correlation_id: string
          status: string
        }[]
      }
      public_cancel_appointment_slot: {
        Args: {
          p_access_token: string
          p_appointment_id: string
          p_correlation_id?: string
          p_reason?: string
        }
        Returns: {
          appointment_id: string
          correlation_id: string
          status: string
        }[]
      }
      public_confirm_appointment_hold: {
        Args: {
          p_access_token: string
          p_appointment_id: string
          p_contact_email: string
          p_contact_name: string
          p_contact_phone?: string
          p_correlation_id?: string
          p_notes?: string
        }
        Returns: {
          appointment_id: string
          contact_id: string
          correlation_id: string
          status: string
        }[]
      }
      public_get_appointment_by_token: {
        Args: { p_access_token: string; p_appointment_id: string }
        Returns: {
          appointment_id: string
          business_id: string
          ends_at: string
          notes: string
          patient_type: string
          resource_id: string
          service_id: string
          starts_at: string
          status: string
        }[]
      }
      public_hold_appointment_slot: {
        Args: {
          p_business_id: string
          p_correlation_id?: string
          p_notes?: string
          p_patient_type?: string
          p_resource_id: string
          p_service_id: string
          p_starts_at: string
        }
        Returns: {
          access_token: string
          appointment_id: string
          conflict: boolean
          correlation_id: string
          held_until: string
        }[]
      }
      public_request_appointment_reschedule: {
        Args: {
          p_access_token: string
          p_appointment_id: string
          p_correlation_id?: string
          p_new_starts_at: string
        }
        Returns: {
          appointment_id: string
          conflict: boolean
          correlation_id: string
          ends_at: string
          starts_at: string
        }[]
      }
      request_appointment_reschedule: {
        Args: {
          p_appointment_id: string
          p_correlation_id?: string
          p_new_starts_at: string
        }
        Returns: {
          appointment_id: string
          conflict: boolean
          correlation_id: string
          ends_at: string
          starts_at: string
        }[]
      }
      update_business_profile: {
        Args: {
          p_business_id: string
          p_description?: string
          p_logo_url?: string
        }
        Returns: undefined
      }
      update_business_settings: {
        Args: {
          p_business_id: string
          p_name: string
          p_timezone: string
        }
        Returns: undefined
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
    Enums: {},
  },
} as const
