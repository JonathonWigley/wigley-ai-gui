// Which session presents an owning session's forms, as a presenter route answers it.
export interface PresenterRoute {
  // The app row id of the session whose popup presents the owner's forms.
  presentIn: string;
  // Whether the presenting session's agent reviews a form before the user sees it.
  reviews: boolean;
  // Whether the presenting session's agent may answer a form itself.
  answers: boolean;
  // A line the presenting session's agent reads first in a review hand-off, such as a pointer to the guide it
  // follows; '' for none.
  reviewNote: string;
}
