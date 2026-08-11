import "server-only";

export type EmailContent = { subject: string; html: string; text: string };

type AppointmentEmailParams = {
  businessName: string;
  serviceName: string;
  resourceName: string;
  startsAt: string;
  timezone: string;
  manageUrl: string;
};

function formatWhen(startsAt: string, timezone: string): string {
  return new Date(startsAt).toLocaleString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
    timeZoneName: "short",
  });
}

const WRAPPER_STYLE =
  "font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; color: #18181b;";
const CARD_STYLE = "border: 1px solid #e4e4e7; border-radius: 12px; padding: 24px; margin: 20px 0;";
const BUTTON_STYLE =
  "display: inline-block; background: #18181b; color: #ffffff; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-size: 14px; font-weight: 500;";

function wrap(heading: string, bodyHtml: string): string {
  return `<div style="${WRAPPER_STYLE}">
    <h1 style="font-size: 20px; font-weight: 600; margin: 24px 0 8px;">${heading}</h1>
    ${bodyHtml}
  </div>`;
}

export function confirmationEmail(params: AppointmentEmailParams): EmailContent {
  const when = formatWhen(params.startsAt, params.timezone);
  return {
    subject: `Confirmed: ${params.serviceName} at ${params.businessName}`,
    html: wrap(
      "Your appointment is confirmed",
      `<div style="${CARD_STYLE}">
        <p style="margin: 0 0 4px; font-weight: 500;">${params.serviceName}</p>
        <p style="margin: 0 0 4px; color: #52525b;">with ${params.resourceName}</p>
        <p style="margin: 0; color: #52525b;">${when}</p>
      </div>
      <p style="color: #52525b; font-size: 14px;">Need to make a change?</p>
      <a href="${params.manageUrl}" style="${BUTTON_STYLE}">Manage your booking</a>`,
    ),
    text: `Your appointment is confirmed.\n\n${params.serviceName} with ${params.resourceName}\n${when}\n\nManage your booking: ${params.manageUrl}`,
  };
}

export function rescheduleEmail(params: AppointmentEmailParams): EmailContent {
  const when = formatWhen(params.startsAt, params.timezone);
  return {
    subject: `Rescheduled: ${params.serviceName} at ${params.businessName}`,
    html: wrap(
      "Your appointment was rescheduled",
      `<div style="${CARD_STYLE}">
        <p style="margin: 0 0 4px; font-weight: 500;">${params.serviceName}</p>
        <p style="margin: 0 0 4px; color: #52525b;">with ${params.resourceName}</p>
        <p style="margin: 0;"><strong>New time:</strong> ${when}</p>
      </div>
      <p style="color: #52525b; font-size: 14px;">Need to make another change?</p>
      <a href="${params.manageUrl}" style="${BUTTON_STYLE}">Manage your booking</a>`,
    ),
    text: `Your appointment was rescheduled.\n\n${params.serviceName} with ${params.resourceName}\nNew time: ${when}\n\nManage your booking: ${params.manageUrl}`,
  };
}

export function reminderEmail(params: AppointmentEmailParams & { hoursBefore: 24 | 2 }): EmailContent {
  const when = formatWhen(params.startsAt, params.timezone);
  const label = params.hoursBefore === 24 ? "tomorrow" : "soon";
  return {
    subject: `Reminder: ${params.serviceName} ${label} at ${params.businessName}`,
    html: wrap(
      params.hoursBefore === 24 ? "Your appointment is tomorrow" : "Your appointment is coming up",
      `<div style="${CARD_STYLE}">
        <p style="margin: 0 0 4px; font-weight: 500;">${params.serviceName}</p>
        <p style="margin: 0 0 4px; color: #52525b;">with ${params.resourceName}</p>
        <p style="margin: 0;">${when}</p>
      </div>
      <p style="color: #52525b; font-size: 14px;">Need to reschedule or cancel?</p>
      <a href="${params.manageUrl}" style="${BUTTON_STYLE}">Manage your booking</a>`,
    ),
    text: `Reminder: your appointment is ${label}.\n\n${params.serviceName} with ${params.resourceName}\n${when}\n\nManage your booking: ${params.manageUrl}`,
  };
}

export function cancellationEmail(params: Omit<AppointmentEmailParams, "manageUrl">): EmailContent {
  const when = formatWhen(params.startsAt, params.timezone);
  return {
    subject: `Cancelled: ${params.serviceName} at ${params.businessName}`,
    html: wrap(
      "Your appointment was cancelled",
      `<div style="${CARD_STYLE}">
        <p style="margin: 0 0 4px; font-weight: 500;">${params.serviceName}</p>
        <p style="margin: 0 0 4px; color: #52525b;">with ${params.resourceName}</p>
        <p style="margin: 0; color: #52525b; text-decoration: line-through;">${when}</p>
      </div>
      <p style="color: #52525b; font-size: 14px;">If this wasn't you, please contact ${params.businessName} directly.</p>`,
    ),
    text: `Your appointment was cancelled.\n\n${params.serviceName} with ${params.resourceName}\n${when}\n\nIf this wasn't you, please contact ${params.businessName} directly.`,
  };
}
