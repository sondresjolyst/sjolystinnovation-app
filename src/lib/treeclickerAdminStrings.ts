import type { LegalPagesEditorStrings } from '@sjolystinnovation/app-kit/admin';

/** The editor's text, in plain full sentences. Every key of the library's strings is set here. */
export const ADMIN_EDITOR_STRINGS: LegalPagesEditorStrings = {
    heading: 'Legal pages',
    title: 'Title',
    bodyMarkdown: 'Text, in Markdown',
    notFilled: 'This text is not filled in yet.',
    loading: 'Loading…',
    save: 'Save',
    saving: 'Saving…',
    loadFailed: 'We could not load the legal pages.',
    required: 'Fill in the title and the text.',
    saved: 'The page is saved.',
    saveFailed: 'We could not save the page.',
    revisionsHeading: 'Earlier versions',
    noRevisions: 'There are no earlier versions.',
    revisionsFailed: 'We could not load the earlier versions.',
    currentRevision: 'Current',
    revisionSaved: 'Saved',
    closeRevision: 'Close',
    revisionFailed: 'We could not open that version.',
    validation: {
        required: 'Fill this in.',
        tooLong: 'Use at most {max} characters.',
    },
};
