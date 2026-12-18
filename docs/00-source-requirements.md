# Source requirements

What the school feeding example has to do: 47 requirements, each with an id the other documents refer to. The `feeding` configuration in `config/` is built to meet them (the iPhone part of TR-1 comes with T40), and the table at the end of [04-tasks.md](04-tasks.md) shows which task covers each one.

## Data entry

| ID | Requirement |
|----|-------------|
| DE-1 | Field staff enter each day's figures on a phone |
| DE-2 | An entry belongs to a day, a kitchen, a school and a class |
| DE-3 | Each entry says how many meals were served |
| DE-4 | The kitchen reports how much of every item it used |
| DE-5 | A delivery is entered with its item, amount, unit and vendor |
| DE-6 | Every item has its own unit, such as kilograms, litres or bags |
| DE-7 | An entry can still be corrected after it was sent |
| DE-8 | Every change leaves a record |
| DE-9 | Entry works without a connection, and the data goes to the server once there is one |

## Stock management

| ID | Requirement |
|----|-------------|
| SM-1 | Stock shows what a day began with, what came in and what was used |
| SM-2 | The balance at the end of the day is worked out by the system, never typed in |
| SM-3 | Usage can be seen for each kitchen |
| SM-4 | Stock belongs to a kitchen, meals belong to a school |
| SM-5 | The system warns when an item is running out or is being used much faster than normal |

## Feeding monitoring

| ID | Requirement |
|----|-------------|
| FM-1 | Meals per day can be broken down by kitchen, by school and by the classes in a school |
| FM-2 | Meals served are shown against the number of enrolled pupils |
| FM-3 | Trends cover a day, week, month, quarter, year or any chosen dates |
| FM-4 | When a day has no entry, the people responsible are told |
| FM-5 | Admins get a calendar of feeding days in which the days without an entry stand out in red |

## Procurement

| ID | Requirement |
|----|-------------|
| PR-1 | Purchase requests are made per category, for example vegetables, fuel or dry goods |
| PR-2 | The request form fills in what is in stock now |
| PR-3 | A request states the amount needed and the dates it should last for |
| PR-4 | Head chefs ask, admins decide |
| PR-5 | An approved request can be emailed to the vendor |

## Admin dashboard

| ID | Requirement |
|----|-------------|
| AD-1 | One figure for all the children fed today |
| AD-2 | Feeding figures for each school and each kitchen |
| AD-3 | Feeding over time, by day, week, month, year or chosen dates |
| AD-4 | How much of each food item every kitchen has used |
| AD-5 | What is in stock at the moment |
| AD-6 | Reports have filters and plain charts, and can be copied or downloaded |

## User access

| ID | Requirement |
|----|-------------|
| UA-1 | There are four roles: teacher, head chef, programme manager and admin |
| UA-2 | A head chef works with the data of one kitchen, their own |
| UA-3 | A manager sees every kitchen and school in their area and can fix mistakes in the data |
| UA-4 | A teacher can look at the meals of their own school, by day and over time, and change nothing |
| UA-5 | Admins look after the lists of people, places and food items |
| UA-6 | It is always possible to find out who sent or corrected something |

## Technical requirements

| ID | Requirement |
|----|-------------|
| TR-1 | Runs on Android, iPhone and Windows |
| TR-2 | New users need very little training |
| TR-3 | Copes with a slow connection or one that drops |
| TR-4 | Data can be both entered and looked at offline |
| TR-5 | Data is kept in one protected place and backed up |
| TR-6 | Exports to Excel and CSV files |
| TR-7 | Can be set up for more than one country |
| TR-8 | Menus can be extended to suit what people eat and what is available locally |
| TR-9 | The usual ingredients can be listed with their prices |
| TR-10 | A purchase can carry the invoice amount and a photo of the invoice |
| TR-11 | Invoice totals are checked, and ones that look too expensive are marked |
