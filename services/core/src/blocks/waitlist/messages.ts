import type { Locale } from '@papperdash/contracts';

export const waitlistEmails = {
  joined: (locale: Locale, leaveLink: string) =>
    locale === 'sv'
      ? {
          subject: 'Tack för att du gick med på PapperDash väntelista',
          text: `Tack för att du gick med på väntelistan. Vi är glada att du vill vara en del av resan.\n\nPå den här resan lovar vi i PapperDash-teamet att dina minnen från nästa jul och nyår med familj och vänner inte längre ska samla damm i galleriet eller i molnet. Vi ska se till att de vackra minnena med dina nära och kära levereras hem till dig med bud, ända till ditt matbord, så att ni kan njuta av dem tillsammans under er fina familjetid. Du kan också välja säker upphämtning i skåp med QR-kod.\n\nVi önskar dig en riktigt god jul och ett gott nytt år 🎉\n\nVår första lansering blir i Lund och Malmö, och därefter planerar vi att lansera i hela Sverige. Vi mejlar dig en gång när vi öppnar nära dig.\n\nVill du ta bort dig från väntelistan? Öppna länken:\n${leaveLink}\n\nTack!\nPapperDash-teamet`,
        }
      : {
          subject: 'Thank you for joining the PapperDash waitlist',
          text: `Thank you for joining the waitlist. We are excited that you want to be part of the journey.\n\nIn this journey, we as the PapperDash team promise that your next Christmas and New Year memories with your family and friends will no longer gather dust in your gallery or in your cloud. We will make sure the beautiful memories with your loved ones are delivered to your home by a delivery rider, right to your dining table, so you can enjoy them together during your beautiful family time. You can also choose secure locker pickup with a QR code.\n\nWish you a very Happy Christmas and Happy New Year 🎉\n\nOur first launch will be in Lund and Malmö, and then we plan to launch across Sweden. We will email you once when we open near you.\n\nWant to remove yourself from the waitlist? Open this link:\n${leaveLink}\n\nThank you!\nThe PapperDash team`,
        },
};
