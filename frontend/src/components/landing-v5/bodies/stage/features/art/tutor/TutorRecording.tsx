'use client';

/**
 * The Tutor card's picture: the app's Tutor screen on one chat, played like
 * a screen recording (./shots, on the feature cards' engine, ../recording).
 * Everything in it is the app's own: the Tutor's sidebar (its courses, the
 * Exam 2 plan in progress, the recent chats with this one current), the
 * session's bar (MA 242 › Chat · Eigenvalues, the chat's ⋯), and the chat
 * panel with its composer, on the sample semester (lib/landing/features/
 * tutor). The student types a question and presses Send; the tutor's trail
 * shows it searching the student's files and is opened on the file it
 * found; the reply streams in from the Lecture 14 slides and ends on a
 * question; the student answers it and the tutor follows up. The screen
 * stays put as the app's does, and the log eases to its end as each piece
 * arrives (the panel's own followBottom); the take fades and starts again.
 *
 * Nothing in it can be reached or clicked (inert, RecordingWindow); no
 * network, nothing stored. It plays only while its card is at the front and
 * on screen, never under reduced motion (the chat's opening stands still).
 */
import { useRef, useState } from 'react';
import { ChatPanel } from '@/components/chat/ChatPanel';
import { ChatMenu } from '@/components/learn/tutor/ChatParts';
import { SessionTopBar } from '@/components/learn/tutor/SessionTopBar';
import { TutorSidebar } from '@/components/learn/tutor/TutorSidebar';
import tutorStyles from '@/components/learn/tutor/tutor.module.css';
import { cn } from '@/lib/cn';
import { TUTOR_CHAT, TUTOR_COURSES, TUTOR_SOURCE, tutorChats, tutorPlans } from '@/lib/landing/features/tutor';
import type { AttachSource } from '@/components/chat/AttachPicker';
import { RecordingWindow } from '../recording/RecordingWindow';
import { useCardRecording } from '../recording/useCardRecording';
import { SOURCE_ROW, TUTOR_ACTS, TUTOR_REEL } from './shots';
import { useTutorTake } from './useTutorTake';

const still = () => {};

export const TUTOR_RECORDING_LABEL =
  'A recording of a Sapling tutor chat on eigenvalues: the tutor searches the student’s files, answers from the Lecture 14 slides with the file shown, ends on a question, and follows up on the student’s answer.';

/** The composer's "+" (the Library's files a message can carry): shown,
 *  never opened. */
const ATTACH: AttachSource = {
  documents: [{ id: 'ma242-lecture-14', file_name: TUTOR_SOURCE, course_id: TUTOR_CHAT.courseId }],
  courseId: TUTOR_CHAT.courseId,
  uploadHref: '/library',
};

/** The screen's frame: edge to edge in the window, no soft edges (the
 *  screen does not scroll; its log does). A container, for the scale. */
const WINDOW = '@container px-0 [mask-image:none]';
/** The screen a little over half size, as tall as the window; a little
 *  larger in a phone's narrow window, where it is laid out as the app is
 *  on a phone (no sidebar). */
const SCALE = 'h-full [zoom:0.55] @max-[360px]:[zoom:0.65]';
/** The Tutor's gutter as the app has it in a window this narrow (16px
 *  below md; a little more here, where nothing else crowds it); its
 *  sidebar goes where the screen is too narrow for it and the chat. */
const SCREEN = cn(tutorStyles.shell, '@container h-full bg-bg [--tutor-gutter:--spacing(5)]');
const SIDE = 'flex min-h-0 @max-[620px]:hidden';

export function TutorRecording({ playing }: { playing: boolean }) {
  const take = useTutorTake();
  const screen = useRef<HTMLDivElement>(null);
  // The trail's row is opened by a click on it, as the student opens it.
  const onAct = (name: string) => {
    if (name === TUTOR_ACTS.source) screen.current?.querySelector<HTMLElement>(SOURCE_ROW)?.click();
    else take.act(name);
  };
  const { windowRef, pageRef, take: n } = useCardRecording({ reel: TUTOR_REEL, playing, onAct, onRestart: take.reset });
  const [now] = useState(() => Date.now());
  const [side] = useState(() => ({ plans: tutorPlans(now), chats: tutorChats(now) }));
  return (
    <RecordingWindow label={TUTOR_RECORDING_LABEL} scale={SCALE} windowRef={windowRef} pageRef={pageRef} className={WINDOW} pageClassName="h-full">
      <div key={n} ref={screen} className={SCREEN}>
        <div className={SIDE}>
          <TutorSidebar
            courses={TUTOR_COURSES}
            courseId={null}
            plans={side.plans}
            chats={side.chats}
            currentChatId={TUTOR_CHAT.id}
            query=""
            setQuery={still}
            newDisabled={false}
            showNew
            onNewPlan={still}
            onNewChat={still}
            onCourse={still}
            onPlan={still}
            onPlans={still}
            onChat={still}
            onAllChats={still}
            onHide={still}
          />
        </div>
        <div className={tutorStyles.main}>
          <SessionTopBar
            kind="chat"
            back={{ label: TUTOR_CHAT.course, onClick: still }}
            title={TUTOR_CHAT.title}
            menu={<ChatMenu title={TUTOR_CHAT.title} onRename={still} onDelete={still} />}
          />
          <div className={tutorStyles.body}>
            <div className={tutorStyles.center}>
              <ChatPanel
                messages={take.messages}
                onSend={take.send}
                draftSeed={take.draft.text}
                draftSeedKey={take.draft.key}
                streamingText={take.streaming}
                streamingActivity={take.activity}
                attach={ATTACH}
              />
            </div>
          </div>
        </div>
      </div>
    </RecordingWindow>
  );
}
