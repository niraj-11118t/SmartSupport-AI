import type { SupportCategory } from '../types/support.ts';

export interface SupportKnowledgeTopic {
  id: string;
  category: SupportCategory;
  title: string;
  summary: string;
  verifiedGuidance: string[];
  detailsToCollect: string[];
  humanHandoffCriteria: string;
  starterPrompt: string;
}

export const WELCOME_MESSAGE =
  'Hello! Welcome to Customer Support. How can I help you today?';

export const SUGGESTED_QUESTIONS: readonly string[] = [
  'How can I track my order?',
  'I need help with my account.',
  'How can I request a refund?',
  'I am facing a technical issue.',
  'I want to speak with a human agent.',
];

export const VERIFIED_SUPPORT_KNOWLEDGE: SupportKnowledgeTopic[] = [
  {
    id: 'order-tracking',
    category: 'Order Tracking',
    title: 'Order Tracking & Delivery Status',
    summary:
      'Guidance for checking order progress, locating order numbers, and preparing delivery inquiries.',
    verifiedGuidance: [
      'Customers can normally find their order ID in their confirmation email or inside the Orders section of their account.',
      'The assistant checks uploaded Knowledge Base delivery policies first and can automatically open a support ticket if shipment verification is needed.',
      'The assistant collects the order reference, customer name, and email so a support specialist can investigate promptly.',
    ],
    detailsToCollect: [
      'Order reference number (if available)',
      'Customer name and email address for ticket follow-up',
      'Whether the parcel is delayed, missing, or showing an incorrect status',
    ],
    humanHandoffCriteria:
      'Recommended when a customer needs live shipment verification, carrier investigation, or address changes.',
    starterPrompt: 'How can I track my order?',
  },
  {
    id: 'account-assistance',
    category: 'Account Assistance',
    title: 'Account Access & Profile Help',
    summary:
      'Safe account recovery steps and profile guidance without requesting sensitive credentials.',
    verifiedGuidance: [
      'For forgotten passwords, advise using the official "Forgot Password" reset option on the sign-in screen.',
      'Never ask for or accept passwords, one-time passcodes (OTPs), security answers, or full payment details in chat.',
      'Account changes requiring identity verification or locked-account overrides can be escalated via a support ticket.',
    ],
    detailsToCollect: [
      'General description of the account issue (sign-in error, profile update, notification settings)',
      'Customer name and email address for support ticket creation (never passwords or OTPs)',
    ],
    humanHandoffCriteria:
      'Required when an account is locked, compromised, or cannot be recovered via standard password reset.',
    starterPrompt: 'I need help with my account.',
  },
  {
    id: 'refunds-returns',
    category: 'Refunds & Returns',
    title: 'Refunds, Returns & Billing Inquiries',
    summary:
      'Clear next steps for initiating a return or refund review grounded in Knowledge Base policies.',
    verifiedGuidance: [
      'The assistant answers refund and return questions strictly from verified policies uploaded in the Knowledge Base.',
      'Ask for the order reference and reason for the refund or return request (for example: damaged item, wrong item, or duplicate charge).',
      'When human review or billing action is needed, the assistant collects your name and email to create a tracked support ticket.',
    ],
    detailsToCollect: [
      'Order reference number',
      'Reason for requesting a refund or return',
      'Customer name and email address for ticket follow-up',
    ],
    humanHandoffCriteria:
      'Required for refund eligibility verification, billing disputes, or issuing reimbursements.',
    starterPrompt: 'How can I request a refund?',
  },
  {
    id: 'technical-support',
    category: 'Technical Support',
    title: 'Technical Troubleshooting',
    summary:
      'Plain-English first-line troubleshooting steps for common web and app issues.',
    verifiedGuidance: [
      'Start with simple, non-technical steps: refresh the page, check internet connectivity, clear browser cache/cookies, or try a private/incognito window.',
      'Ask what device, browser, or app version the customer is using and what exact message appears on screen.',
      'If basic steps do not resolve the problem, the assistant can create a support ticket with your full issue context.',
    ],
    detailsToCollect: [
      'Exact error message or unexpected behavior',
      'Device type and browser or app environment',
      'Customer name and email address if escalation is required',
    ],
    humanHandoffCriteria:
      'Recommended when basic troubleshooting does not resolve the issue or a bug investigation is needed.',
    starterPrompt: 'I am facing a technical issue.',
  },
  {
    id: 'human-escalation',
    category: 'Human Escalation',
    title: 'Human Support Handoff & Ticket Creation',
    summary:
      'Direct support ticket creation and escalation whenever a customer requests a human specialist.',
    verifiedGuidance: [
      'Always respect a direct request to speak with a human agent without pushing back.',
      'Collect the customer name and email address along with issue details to automatically generate a tracked Support Ticket ID.',
      'Support agents can review the conversation summary, update ticket status/priority, and record internal notes.',
    ],
    detailsToCollect: [
      'Customer full name and email address',
      'Brief summary of the issue',
      'Preferred way to resolve the issue',
    ],
    humanHandoffCriteria:
      'Triggered immediately whenever requested by the customer or when live account/system action is required.',
    starterPrompt: 'I want to speak with a human agent.',
  },
];
