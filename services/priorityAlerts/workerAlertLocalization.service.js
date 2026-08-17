import VendorUsers from "../../models/VendorUsers.js";

export const SUPPORTED_WORKER_LANGUAGES = Object.freeze(["en", "hi", "mr"]);
export const DEFAULT_WORKER_LANGUAGE = "en";

const COPY = Object.freeze({
  en: {
    ATTENDANCE_APPROVED: { status: "APPROVED", title: "Attendance approved", titleNextDay: "Tomorrow's attendance is approved", message: "You're approved to check in. Your confirmed window is shown below.", messageNextDay: "You're approved for tomorrow. Check in during the confirmed window below.", dismiss: "Close", primary: "Open Warkr", notificationTitle: "Attendance approved ✓", notificationBody: "Your attendance is approved. Check your confirmed check-in window.", siteLabel: "Site", timeLabel: "Check-in window" },
    ATTENDANCE_REJECTED: { status: "REJECTED", title: "Attendance not approved", message: "Your attendance request was not approved. Review the reason below and open Warkr for the next step.", dismiss: "Close", primary: "Open Warkr", notificationTitle: "Attendance not approved", notificationBody: "Your attendance request was not approved. Open Warkr to review the reason.", siteLabel: "Site", timeLabel: "Decision" },
    WORKER_POOL_OFFER: { status: "NEW WORK", title: "A new work opportunity is available", message: "This job matches your work profile. Review the site, role, reporting time and earning details below before accepting.", dismiss: "Not now", primary: "Accept job", secondary: "View job", notificationTitle: "New work opportunity", notificationBody: "A matching Warkr job is available. Review the details before accepting.", siteLabel: "Site", timeLabel: "Report time", requestPermission: "Request permission" },
    WORKER_POOL_OFFER_ACCEPTED: { status: "WORK CONFIRMED", title: "Your work is confirmed", message: "Your job has been accepted and confirmed. Review the site, reporting time and supervisor details below.", dismiss: "Close", primary: "View job", secondary: "Open Warkr", notificationTitle: "Work confirmed", notificationBody: "Your Warkr job is confirmed. Check the site and reporting time.", siteLabel: "Site", timeLabel: "Report time" },
    CHECKIN_READINESS_DUE: { status: "CHECK-IN SOON", title: "Your check-in is coming up", message: "Get ready for your confirmed check-in window. Your site and timing are shown below.", dismiss: "Later", primary: "View job", secondary: "I'm ready", snooze: "Snooze 10 min", notificationTitle: "Check-in reminder", notificationBody: "Your check-in window is coming up. Be ready to check in on time.", siteLabel: "Site", timeLabel: "Check-in window" },
    CHECKOUT_DUE: { status: "CHECK-OUT DUE", title: "Your checkout is open", message: "Your workday checkout window is open. Complete checkout before the closing time shown below.", dismiss: "Remind later", primary: "Check out now", secondary: "View work", notificationTitle: "Checkout reminder", notificationBody: "Your checkout window is open. Complete checkout before it closes.", siteLabel: "Site", timeLabel: "Checkout window" },
    CHECKOUT_OVERDUE: { status: "CHECK-OUT OVERDUE", title: "Checkout still pending", message: "You are still checked in. Complete checkout now to finish today's attendance correctly.", dismiss: "Remind later", primary: "Check out now", secondary: "View work", notificationTitle: "Checkout required now", notificationBody: "You are still checked in. Complete checkout now.", siteLabel: "Site", timeLabel: "Checkout window" },
    SITE_EXIT_WARNING: { status: "SITE BOUNDARY", title: "You are near the site boundary", message: "Stay inside the assigned site area so your attendance continues without interruption.", dismiss: "Close", primary: "Return to site", secondary: "Open Warkr", notificationTitle: "Site boundary warning", notificationBody: "You are near the assigned site boundary. Stay inside to keep attendance active.", siteLabel: "Site", timeLabel: "Detected", distanceLabel: "Boundary distance" },
    SITE_EXIT_DETECTED: { status: "SITE EXIT", title: "You are outside the assigned site", message: "Warkr confirmed that you are outside your assigned site. Return inside the site boundary to keep attendance active, or request temporary permission if you need to stay outside.", dismiss: "Close alert", primary: "Return to site", secondary: "Open site map", requestPermission: "Request temporary permission", notificationTitle: "Site exit detected", notificationBody: "You are outside your assigned site. Return to site to keep attendance active.", siteLabel: "Site", timeLabel: "Outside since", distanceLabel: "Outside distance" },
    SITE_EXIT_ESCALATED: { status: "RETURN REQUIRED", title: "You are still outside the assigned site", message: "This site-exit incident has escalated because you remain outside. Return to the assigned site now, or request temporary permission if you need to remain outside.", dismiss: "Close alert", primary: "Return to site now", secondary: "Open site map", requestPermission: "Request temporary permission", notificationTitle: "Return to site now", notificationBody: "You are still outside the assigned site. Return now or request temporary permission.", siteLabel: "Site", timeLabel: "Outside since", distanceLabel: "Outside distance" },
    SITE_RETURNED: { status: "BACK ON SITE", title: "You are back inside the site", message: "Your return to the assigned site has been confirmed. Site attendance monitoring is back to normal.", dismiss: "Close", primary: "Open Warkr", notificationTitle: "Back on site", notificationBody: "Your return inside the assigned site has been confirmed.", siteLabel: "Site", timeLabel: "Returned at" },
    SITE_EXIT_RESOLVED: { status: "INCIDENT CLOSED", title: "Site exit incident closed", message: "This site-exit incident has been resolved and closed. Open Warkr if you need to review the attendance status.", dismiss: "Close", primary: "Open Warkr", notificationTitle: "Site exit incident closed", notificationBody: "Your site-exit incident has been resolved.", siteLabel: "Site", timeLabel: "Resolved at" },
  },
  hi: {
    ATTENDANCE_APPROVED: { status: "मंजूर", title: "हाजिरी मंजूर हुई", titleNextDay: "कल की हाजिरी मंजूर हुई", message: "आप चेक-इन कर सकते हैं। नीचे दिया गया समय आपका तय चेक-इन समय है।", messageNextDay: "कल की हाजिरी मंजूर है। नीचे दिए समय में चेक-इन करें।", dismiss: "बंद करें", primary: "Warkr खोलें", notificationTitle: "हाजिरी मंजूर हुई ✓", notificationBody: "आपकी हाजिरी मंजूर है। तय चेक-इन समय देखें।", siteLabel: "साइट", timeLabel: "चेक-इन समय" },
    ATTENDANCE_REJECTED: { status: "अस्वीकृत", title: "हाजिरी मंजूर नहीं हुई", message: "आपकी हाजिरी की विनती मंजूर नहीं हुई। नीचे कारण देखें और अगले कदम के लिए Warkr खोलें।", dismiss: "बंद करें", primary: "Warkr खोलें", notificationTitle: "हाजिरी मंजूर नहीं हुई", notificationBody: "आपकी हाजिरी मंजूर नहीं हुई। कारण देखने के लिए Warkr खोलें।", siteLabel: "साइट", timeLabel: "फैसला" },
    WORKER_POOL_OFFER: { status: "नया काम", title: "आपके लिए नया काम उपलब्ध है", message: "यह काम आपकी प्रोफाइल से मेल खाता है। स्वीकार करने से पहले नीचे साइट, भूमिका, रिपोर्टिंग समय और कमाई की जानकारी देखें।", dismiss: "अभी नहीं", primary: "काम स्वीकार करें", secondary: "काम देखें", notificationTitle: "नया काम उपलब्ध है", notificationBody: "आपके लिए Warkr में एक मेल खाता काम उपलब्ध है। स्वीकार करने से पहले जानकारी देखें।", siteLabel: "साइट", timeLabel: "रिपोर्टिंग समय", requestPermission: "अनुमति माँगें" },
    WORKER_POOL_OFFER_ACCEPTED: { status: "काम पक्का", title: "आपका काम पक्का हो गया है", message: "आपका काम स्वीकार होकर पक्का हो गया है। नीचे साइट, रिपोर्टिंग समय और सुपरवाइज़र की जानकारी देखें।", dismiss: "बंद करें", primary: "काम देखें", secondary: "Warkr खोलें", notificationTitle: "काम पक्का हुआ", notificationBody: "आपका Warkr काम पक्का हो गया है। साइट और रिपोर्टिंग समय देखें।", siteLabel: "साइट", timeLabel: "रिपोर्टिंग समय" },
    CHECKIN_READINESS_DUE: { status: "चेक-इन जल्द", title: "आपका चेक-इन समय आने वाला है", message: "अपने तय चेक-इन समय के लिए तैयार रहें। नीचे साइट और समय देखें।", dismiss: "बाद में", primary: "काम देखें", secondary: "मैं तैयार हूँ", snooze: "10 मिनट बाद याद दिलाएँ", notificationTitle: "चेक-इन रिमाइंडर", notificationBody: "आपका चेक-इन समय आने वाला है। समय पर चेक-इन के लिए तैयार रहें।", siteLabel: "साइट", timeLabel: "चेक-इन समय" },
    CHECKOUT_DUE: { status: "चेक-आउट बाकी", title: "आपका चेक-आउट शुरू हो गया है", message: "आज का चेक-आउट समय शुरू हो गया है। नीचे दिए बंद होने के समय से पहले चेक-आउट पूरा करें।", dismiss: "बाद में याद दिलाएँ", primary: "अभी चेक-आउट करें", secondary: "काम देखें", notificationTitle: "चेक-आउट रिमाइंडर", notificationBody: "चेक-आउट समय शुरू हो गया है। समय खत्म होने से पहले चेक-आउट पूरा करें।", siteLabel: "साइट", timeLabel: "चेक-आउट समय" },
    CHECKOUT_OVERDUE: { status: "चेक-आउट ओवरड्यू", title: "चेक-आउट अभी बाकी है", message: "आप अभी भी चेक-इन हैं। आज की हाजिरी सही तरीके से पूरा करने के लिए अभी चेक-आउट करें।", dismiss: "बाद में याद दिलाएँ", primary: "अभी चेक-आउट करें", secondary: "काम देखें", notificationTitle: "अभी चेक-आउट करना जरूरी है", notificationBody: "आप अभी भी चेक-इन हैं। अभी चेक-आउट पूरा करें।", siteLabel: "साइट", timeLabel: "चेक-आउट समय" },
    SITE_EXIT_WARNING: { status: "साइट सीमा", title: "आप साइट की सीमा के पास हैं", message: "हाजिरी बिना रुकावट जारी रखने के लिए निर्धारित साइट की सीमा के अंदर रहें।", dismiss: "बंद करें", primary: "साइट पर लौटें", secondary: "Warkr खोलें", notificationTitle: "साइट सीमा चेतावनी", notificationBody: "आप निर्धारित साइट की सीमा के पास हैं। हाजिरी जारी रखने के लिए साइट के अंदर रहें।", siteLabel: "साइट", timeLabel: "पता चला", distanceLabel: "सीमा दूरी" },
    SITE_EXIT_DETECTED: { status: "साइट से बाहर", title: "आप निर्धारित साइट से बाहर हैं", message: "Warkr ने पुष्टि की है कि आप निर्धारित साइट से बाहर हैं। हाजिरी जारी रखने के लिए साइट की सीमा के अंदर वापस जाएँ, या बाहर रहना जरूरी हो तो अस्थायी अनुमति माँगें।", dismiss: "अलर्ट बंद करें", primary: "साइट पर लौटें", secondary: "साइट मैप खोलें", requestPermission: "अस्थायी अनुमति माँगें", notificationTitle: "साइट से बाहर होने की पुष्टि", notificationBody: "आप निर्धारित साइट से बाहर हैं। हाजिरी जारी रखने के लिए साइट पर वापस जाएँ।", siteLabel: "साइट", timeLabel: "बाहर होने का समय", distanceLabel: "साइट से दूरी" },
    SITE_EXIT_ESCALATED: { status: "वापसी जरूरी", title: "आप अभी भी निर्धारित साइट से बाहर हैं", message: "आपके साइट से बाहर रहने के कारण यह अलर्ट एस्केलेट हो गया है। अभी निर्धारित साइट पर वापस जाएँ, या बाहर रहना जरूरी हो तो अस्थायी अनुमति माँगें।", dismiss: "अलर्ट बंद करें", primary: "अभी साइट पर लौटें", secondary: "साइट मैप खोलें", requestPermission: "अस्थायी अनुमति माँगें", notificationTitle: "अभी साइट पर लौटें", notificationBody: "आप अभी भी निर्धारित साइट से बाहर हैं। अभी वापस जाएँ या अस्थायी अनुमति माँगें।", siteLabel: "साइट", timeLabel: "बाहर होने का समय", distanceLabel: "साइट से दूरी" },
    SITE_RETURNED: { status: "साइट पर वापस", title: "आप साइट की सीमा के अंदर वापस आ गए हैं", message: "निर्धारित साइट पर आपकी वापसी की पुष्टि हो गई है। साइट हाजिरी निगरानी अब सामान्य रूप से जारी है।", dismiss: "बंद करें", primary: "Warkr खोलें", notificationTitle: "साइट पर वापसी की पुष्टि", notificationBody: "निर्धारित साइट की सीमा के अंदर आपकी वापसी की पुष्टि हो गई है।", siteLabel: "साइट", timeLabel: "वापसी का समय" },
    SITE_EXIT_RESOLVED: { status: "मामला बंद", title: "साइट एग्जिट मामला बंद हुआ", message: "यह साइट एग्जिट मामला हल होकर बंद कर दिया गया है। हाजिरी की स्थिति देखने के लिए Warkr खोलें।", dismiss: "बंद करें", primary: "Warkr खोलें", notificationTitle: "साइट एग्जिट मामला बंद हुआ", notificationBody: "आपका साइट एग्जिट मामला हल हो गया है।", siteLabel: "साइट", timeLabel: "हल होने का समय" },
  },
  mr: {
    ATTENDANCE_APPROVED: { status: "मंजूर", title: "हजेरी मंजूर झाली", titleNextDay: "उद्याची हजेरी मंजूर झाली", message: "तुम्ही चेक-इन करू शकता. खाली तुमची निश्चित चेक-इन वेळ दिली आहे.", messageNextDay: "उद्याची हजेरी मंजूर आहे. खाली दिलेल्या वेळेत चेक-इन करा.", dismiss: "बंद करा", primary: "Warkr उघडा", notificationTitle: "हजेरी मंजूर झाली ✓", notificationBody: "तुमची हजेरी मंजूर आहे. निश्चित चेक-इन वेळ पहा.", siteLabel: "साइट", timeLabel: "चेक-इन वेळ" },
    ATTENDANCE_REJECTED: { status: "नाकारले", title: "हजेरी मंजूर झाली नाही", message: "तुमची हजेरी विनंती मंजूर झाली नाही. खाली कारण पहा आणि पुढील पावलासाठी Warkr उघडा.", dismiss: "बंद करा", primary: "Warkr उघडा", notificationTitle: "हजेरी मंजूर झाली नाही", notificationBody: "तुमची हजेरी मंजूर झाली नाही. कारण पाहण्यासाठी Warkr उघडा.", siteLabel: "साइट", timeLabel: "निर्णय" },
    WORKER_POOL_OFFER: { status: "नवीन काम", title: "तुमच्यासाठी नवीन काम उपलब्ध आहे", message: "हे काम तुमच्या प्रोफाइलशी जुळते. स्वीकारण्यापूर्वी खाली साइट, भूमिका, रिपोर्टिंग वेळ आणि कमाईची माहिती पहा.", dismiss: "आत्ता नाही", primary: "काम स्वीकारा", secondary: "काम पहा", notificationTitle: "नवीन काम उपलब्ध आहे", notificationBody: "तुमच्यासाठी Warkr मध्ये जुळणारे काम उपलब्ध आहे. स्वीकारण्यापूर्वी माहिती पहा.", siteLabel: "साइट", timeLabel: "रिपोर्टिंग वेळ", requestPermission: "परवानगी मागा" },
    WORKER_POOL_OFFER_ACCEPTED: { status: "काम निश्चित", title: "तुमचे काम निश्चित झाले आहे", message: "तुमचे काम स्वीकारले गेले असून निश्चित झाले आहे. खाली साइट, रिपोर्टिंग वेळ आणि सुपरवायझरची माहिती पहा.", dismiss: "बंद करा", primary: "काम पहा", secondary: "Warkr उघडा", notificationTitle: "काम निश्चित झाले", notificationBody: "तुमचे Warkr काम निश्चित झाले आहे. साइट आणि रिपोर्टिंग वेळ पहा.", siteLabel: "साइट", timeLabel: "रिपोर्टिंग वेळ" },
    CHECKIN_READINESS_DUE: { status: "चेक-इन लवकर", title: "तुमची चेक-इन वेळ जवळ आली आहे", message: "तुमच्या निश्चित चेक-इन वेळेसाठी तयार रहा. खाली साइट आणि वेळ पहा.", dismiss: "नंतर", primary: "काम पहा", secondary: "मी तयार आहे", snooze: "10 मिनिटांनी आठवण करा", notificationTitle: "चेक-इन रिमाइंडर", notificationBody: "तुमची चेक-इन वेळ जवळ आली आहे. वेळेवर चेक-इन करण्यासाठी तयार रहा.", siteLabel: "साइट", timeLabel: "चेक-इन वेळ" },
    CHECKOUT_DUE: { status: "चेक-आउट बाकी", title: "तुमची चेक-आउट वेळ सुरू झाली आहे", message: "आजची चेक-आउट वेळ सुरू झाली आहे. खाली दिलेल्या बंद होण्याच्या वेळेपूर्वी चेक-आउट पूर्ण करा.", dismiss: "नंतर आठवण करा", primary: "आता चेक-आउट करा", secondary: "काम पहा", notificationTitle: "चेक-आउट रिमाइंडर", notificationBody: "चेक-आउट वेळ सुरू झाली आहे. वेळ संपण्यापूर्वी चेक-आउट पूर्ण करा.", siteLabel: "साइट", timeLabel: "चेक-आउट वेळ" },
    CHECKOUT_OVERDUE: { status: "चेक-आउट ओव्हरड्यू", title: "चेक-आउट अजून बाकी आहे", message: "तुम्ही अजूनही चेक-इन आहात. आजची हजेरी योग्यरीत्या पूर्ण करण्यासाठी आता चेक-आउट करा.", dismiss: "नंतर आठवण करा", primary: "आता चेक-आउट करा", secondary: "काम पहा", notificationTitle: "आता चेक-आउट करणे आवश्यक आहे", notificationBody: "तुम्ही अजूनही चेक-इन आहात. आता चेक-आउट पूर्ण करा.", siteLabel: "साइट", timeLabel: "चेक-आउट वेळ" },
    SITE_EXIT_WARNING: { status: "साइट सीमा", title: "तुम्ही साइटच्या सीमेजवळ आहात", message: "हजेरीमध्ये अडथळा येऊ नये म्हणून नेमून दिलेल्या साइटच्या हद्दीत रहा.", dismiss: "बंद करा", primary: "साइटवर परत या", secondary: "Warkr उघडा", notificationTitle: "साइट सीमा इशारा", notificationBody: "तुम्ही नेमून दिलेल्या साइटच्या सीमेजवळ आहात. हजेरी सुरू ठेवण्यासाठी साइटच्या आत रहा.", siteLabel: "साइट", timeLabel: "आढळले", distanceLabel: "सीमा अंतर" },
    SITE_EXIT_DETECTED: { status: "साइटच्या बाहेर", title: "तुम्ही नेमून दिलेल्या साइटच्या बाहेर आहात", message: "Warkr ने तुम्ही नेमून दिलेल्या साइटच्या बाहेर असल्याची पुष्टी केली आहे. हजेरी सुरू ठेवण्यासाठी साइटच्या हद्दीत परत या, किंवा बाहेर राहणे आवश्यक असल्यास तात्पुरती परवानगी मागा.", dismiss: "अलर्ट बंद करा", primary: "साइटवर परत या", secondary: "साइट नकाशा उघडा", requestPermission: "तात्पुरती परवानगी मागा", notificationTitle: "साइटच्या बाहेर असल्याची पुष्टी", notificationBody: "तुम्ही नेमून दिलेल्या साइटच्या बाहेर आहात. हजेरी सुरू ठेवण्यासाठी साइटवर परत या.", siteLabel: "साइट", timeLabel: "बाहेर असल्यापासून", distanceLabel: "साइटपासून अंतर" },
    SITE_EXIT_ESCALATED: { status: "परत येणे आवश्यक", title: "तुम्ही अजूनही नेमून दिलेल्या साइटच्या बाहेर आहात", message: "तुम्ही साइटच्या बाहेरच असल्यामुळे हा अलर्ट एस्कलेट झाला आहे. आता नेमून दिलेल्या साइटवर परत या, किंवा बाहेर राहणे आवश्यक असल्यास तात्पुरती परवानगी मागा.", dismiss: "अलर्ट बंद करा", primary: "आता साइटवर परत या", secondary: "साइट नकाशा उघडा", requestPermission: "तात्पुरती परवानगी मागा", notificationTitle: "आता साइटवर परत या", notificationBody: "तुम्ही अजूनही नेमून दिलेल्या साइटच्या बाहेर आहात. आता परत या किंवा तात्पुरती परवानगी मागा.", siteLabel: "साइट", timeLabel: "बाहेर असल्यापासून", distanceLabel: "साइटपासून अंतर" },
    SITE_RETURNED: { status: "साइटवर परत", title: "तुम्ही साइटच्या हद्दीत परत आला आहात", message: "नेमून दिलेल्या साइटवर तुमची परत येण्याची पुष्टी झाली आहे. साइट हजेरी निरीक्षण आता सामान्यपणे सुरू आहे.", dismiss: "बंद करा", primary: "Warkr उघडा", notificationTitle: "साइटवर परत आल्याची पुष्टी", notificationBody: "नेमून दिलेल्या साइटच्या हद्दीत तुमची परत येण्याची पुष्टी झाली आहे.", siteLabel: "साइट", timeLabel: "परत येण्याची वेळ" },
    SITE_EXIT_RESOLVED: { status: "प्रकरण बंद", title: "साइट एग्जिट प्रकरण बंद झाले", message: "हे साइट एग्जिट प्रकरण निकाली काढून बंद करण्यात आले आहे. हजेरीची स्थिती पाहण्यासाठी Warkr उघडा.", dismiss: "बंद करा", primary: "Warkr उघडा", notificationTitle: "साइट एग्जिट प्रकरण बंद झाले", notificationBody: "तुमचे साइट एग्जिट प्रकरण निकाली निघाले आहे.", siteLabel: "साइट", timeLabel: "निकाली निघाल्याची वेळ" },
  },
});

export function normalizeWorkerLanguage(value) {
  const language = String(value || "").trim().toLowerCase().split("-")[0];
  return SUPPORTED_WORKER_LANGUAGES.includes(language) ? language : DEFAULT_WORKER_LANGUAGE;
}

export async function resolveWorkerPreferredLanguage(workerId) {
  if (!workerId) return DEFAULT_WORKER_LANGUAGE;
  const worker = await VendorUsers.findById(workerId).select("profile.preferredLanguage").lean();
  return normalizeWorkerLanguage(worker?.profile?.preferredLanguage);
}

export function localizeWorkerPriorityAlert(event, languageValue) {
  const language = normalizeWorkerLanguage(languageValue);
  const fallback = COPY.en[event.type] || {};
  const selected = COPY[language]?.[event.type] || fallback;
  const text = { ...fallback, ...selected };
  const isNextDay = Boolean(event?.data?.isNextDay);

  const title = isNextDay && text.titleNextDay ? text.titleNextDay : text.title || "Warkr";
  const message = isNextDay && text.messageNextDay ? text.messageNextDay : text.message || "";
  const primary = text.primary || "Open Warkr";
  const dismiss = text.dismiss || "Close";
  const secondary = text.secondary || "";

  return {
    ...event,
    data: {
      ...event.data,
      language,
      localizedStatusLabel: text.status || "Warkr",
      localizedTitle: title,
      localizedMessage: message,
      localizedPrimaryCta: primary,
      localizedDismissCta: dismiss,
      localizedSecondaryCta: secondary,
      localizedSnoozeCta: text.snooze || "",
      localizedRequestPermissionCta: text.requestPermission || "",
      localizedSiteLabel: text.siteLabel || "Site",
      localizedTimeLabel: text.timeLabel || "Time",
      localizedDistanceLabel: text.distanceLabel || "Distance",
    },
    presentation: {
      ...event.presentation,
      language,
      statusLabel: text.status || "Warkr",
      title,
      message,
      primaryCta: primary,
      dismissCta: dismiss,
      secondaryCta: secondary,
      snoozeCta: text.snooze || "",
      requestPermissionCta: text.requestPermission || "",
      notification: {
        title: text.notificationTitle || title,
        body: text.notificationBody || message,
      },
    },
    metadata: {
      ...event.metadata,
      localization: {
        language,
        fallbackLanguage: DEFAULT_WORKER_LANGUAGE,
        source: "profile.preferredLanguage",
        version: "2026.08.notification-redesign.phase12.v1",
      },
    },
  };
}

export function getWorkerPriorityAlertCopy(languageValue, type) {
  const language = normalizeWorkerLanguage(languageValue);
  return { ...(COPY.en[type] || {}), ...(COPY[language]?.[type] || {}) };
}
