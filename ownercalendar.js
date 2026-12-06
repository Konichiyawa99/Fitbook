/* GTG FITNESS - OWNER CALENDAR
   Supabase integration for:
   - Classes
   - Personal Training
   - Maintenance
   - Holidays
*/
(function () {
    'use strict';

    const monthSelect = document.getElementById('month-select');
    const yearLabel = document.getElementById('calendar-year');
    const calendar = document.querySelector('.big-calendar');
    const scheduleTitle = document.getElementById('schedule-title');

    const eventType = document.getElementById('event-type');
    const classSelect = document.getElementById('class-select');
    const classField = document.getElementById('class-field');
    const eventTitleField = document.getElementById('event-title-field');
    const eventTitle = document.getElementById('event-title');
    const trainerSelect = document.getElementById('trainer');
    const startTime = document.getElementById('start-time');
    const endTime = document.getElementById('end-time');
    const descriptionField = document.getElementById('description-field');
    const eventDescription = document.getElementById('event-description');

    const saveButton = document.getElementById('save-event');
    const eventList = document.getElementById('event-list');
    const emptyMessage = document.getElementById('empty-message');
    const eventForm = document.getElementById('event-form');

    const monthNames = [
        'January', 'February', 'March', 'April',
        'May', 'June', 'July', 'August',
        'September', 'October', 'November', 'December'
    ];

    let currentDate = new Date();
    let currentYear = currentDate.getFullYear();
    let currentMonth = currentDate.getMonth();

    let selectedDate = null;
    let selectedCell = null;

    let trainers = [];
    let classes = [];
    let schedules = [];
    let otherEvents = [];

    function getDateKey(year, month, day) {
        return year + '-' +
            String(month + 1).padStart(2, '0') + '-' +
            String(day).padStart(2, '0');
    }

    function getSelectedDateKey() {
        if (!selectedDate) return null;

        return getDateKey(
            selectedDate.year,
            selectedDate.month,
            selectedDate.day
        );
    }

    function formatTime(time) {
        if (!time) return '';

        const parts = String(time).split(':');
        const hour = parseInt(parts[0], 10);
        const minute = parts[1];

        return ((hour % 12) || 12) + ':' + minute +
            (hour >= 12 ? ' PM' : ' AM');
    }

    function addMinutes(time, minutes) {
        const parts = time.split(':');

        let total = parseInt(parts[0], 10) * 60 +
            parseInt(parts[1], 10) + minutes;

        total = total % 1440;

        return String(Math.floor(total / 60)).padStart(2, '0') +
            ':' + String(total % 60).padStart(2, '0');
    }

    function getDuration(start, end) {
        const startParts = start.split(':');
        const endParts = end.split(':');

        const startMinutes =
            parseInt(startParts[0], 10) * 60 +
            parseInt(startParts[1], 10);

        const endMinutes =
            parseInt(endParts[0], 10) * 60 +
            parseInt(endParts[1], 10);

        return endMinutes - startMinutes;
    }

    function getTrainerName(trainer) {
        if (!trainer) return 'Unassigned trainer';

        return trainer.name || 'Unassigned trainer';
    }

    function showError(message) {
        console.error('Owner Calendar:', message);
        alert(message);
    }

    function addOption(select, value, text) {
        const option = document.createElement('option');

        option.value = value;
        option.textContent = text;

        select.appendChild(option);
    }

    // LOAD TRAINERS
    async function loadTrainers(client) {
        const result = await client
            .from('tbl_trainer')
            .select('trainerid, employeeid, specialty');

        if (result.error) throw result.error;

        const employeeResult = await client
            .from('tbl_employee')
            .select('employeeid, firstname, lastname');

        if (employeeResult.error) throw employeeResult.error;

        const employees = employeeResult.data || [];

        trainers = (result.data || []).map(function (trainer) {
            const employee = employees.find(function (item) {
                return String(item.employeeid) ===
                    String(trainer.employeeid);
            });

            const name = employee
                ? [employee.firstname, employee.lastname]
                    .filter(Boolean).join(' ')
                : 'Trainer #' + trainer.trainerid;

            return {
                id: trainer.trainerid,
                name: name,
                specialty: trainer.specialty
            };
        });

        trainerSelect.innerHTML =
            '<option value="">Select a trainer</option>';

        trainers.forEach(function (trainer) {
            addOption(
                trainerSelect,
                trainer.id,
                trainer.name
            );
        });
    }

    // LOAD CLASSES
    async function loadClasses(client) {
        const result = await client
            .from('tbl_classes')
            .select('classesid, classesname, capacity, difficulties, status')
            .order('classesname');

        if (result.error) throw result.error;

        classes = result.data || [];

        classSelect.innerHTML =
            '<option value="">Select a class</option>';

        classes.forEach(function (item) {
            const label = item.classesname || 'Class #' + item.classesid;

            addOption(
                classSelect,
                item.classesid,
                label
            );
        });
    }

    // LOAD SCHEDULES AND OTHER EVENTS
    async function loadEvents(client) {
        const scheduleResult = await client
            .from('tbl_schedule')
            .select('scheduleid, classesid, trainerid, scheduledate, time, slotsfilled, duration_minutes');

        if (scheduleResult.error) throw scheduleResult.error;

        const otherResult = await client
            .from('tbl_calendar_event')
            .select('*');

        if (otherResult.error) throw otherResult.error;

        schedules = scheduleResult.data || [];
        otherEvents = otherResult.data || [];

        renderCalendar();
        if (selectedDate) renderEventList();
    }

    // CALENDAR MONTH DROPDOWN
    function populateMonthSelect() {
        monthSelect.innerHTML = '';

        monthNames.forEach(function (name, index) {
            addOption(monthSelect, index, name);
        });

        monthSelect.value = currentMonth;
        yearLabel.textContent = currentYear;
    }

    // CALENDAR DAY BUTTONS
    function addCell(day, isToday) {
        const cell = document.createElement(
            day ? 'button' : 'span'
        );

        cell.className = 'big-calendar__cell';

        if (!day) {
            cell.classList.add('big-calendar__cell--blank');
        } else {
            cell.type = 'button';
            cell.textContent = day;

            if (isToday) {
                cell.classList.add('is-today');
            }

            const key = getDateKey(
                currentYear,
                currentMonth,
                day
            );

            const hasEvents =
                schedules.some(function (item) {
                    return item.scheduledate === key;
                }) ||
                otherEvents.some(function (item) {
                    return item.eventdate === key;
                });

            if (hasEvents) {
                cell.classList.add('has-events');
                cell.title = 'Events scheduled';
            }

            cell.addEventListener('click', function () {
                selectDate(cell, day);
            });
        }

        calendar.appendChild(cell);
    }

    function renderCalendar() {
        calendar.querySelectorAll('.big-calendar__cell')
            .forEach(function (cell) {
                cell.remove();
            });

        calendar.setAttribute(
            'aria-label',
            monthNames[currentMonth] + ' ' + currentYear
        );

        selectedCell = null;

        const firstWeekday =
            new Date(currentYear, currentMonth, 1).getDay();

        const totalDays =
            new Date(currentYear, currentMonth + 1, 0).getDate();

        for (let i = 0; i < firstWeekday; i++) {
            addCell(null, false);
        }

        for (let day = 1; day <= totalDays; day++) {
            const isToday =
                currentYear === currentDate.getFullYear() &&
                currentMonth === currentDate.getMonth() &&
                day === currentDate.getDate();

            addCell(day, isToday);
        }

        const trailingBlanks =
            (7 - ((firstWeekday + totalDays) % 7)) % 7;

        for (let i = 0; i < trailingBlanks; i++) {
            addCell(null, false);
        }

        if (
            currentYear === currentDate.getFullYear() &&
            currentMonth === currentDate.getMonth()
        ) {
            const todayCell = calendar.querySelector('.is-today');

            if (todayCell) {
                selectDate(todayCell, currentDate.getDate());
            }
        } else {
            selectedDate = null;
            emptyMessage.style.display = 'block';
            eventForm.style.display = 'none';
            scheduleTitle.textContent = 'Select a Date';
        }
    }

    // SELECT DATE
    function selectDate(cell, day) {
        if (selectedCell) {
            selectedCell.classList.remove('is-selected');
        }

        cell.classList.add('is-selected');
        selectedCell = cell;

        selectedDate = {
            year: currentYear,
            month: currentMonth,
            day: day
        };

        scheduleTitle.textContent =
            monthNames[currentMonth] + ' ' +
            day + ', ' + currentYear;

        emptyMessage.style.display = 'none';
        eventForm.style.display = 'block';

        renderEventList();
    }

    // SHOW OR HIDE FORM FIELDS
    function updateFormFields() {
        const type = eventType.value;

        classField.style.display =
            type === 'Class' ? 'block' : 'none';

        eventTitleField.style.display =
            type === 'Maintenance' || type === 'Holiday'
                ? 'block' : 'none';

        descriptionField.style.display =
            type === 'Maintenance' || type === 'Holiday'
                ? 'block' : 'none';

        trainerSelect.parentElement.style.display =
            type === 'Holiday' ? 'none' : 'block';

        if (type === 'Holiday') {
            trainerSelect.value = '';
        }
    }

    // SAVE EVENT
    async function saveEvent() {
        if (!selectedDate) {
            alert('Please select a date first.');
            return;
        }

        const type = eventType.value;
        const start = startTime.value;
        const end = endTime.value;
        const trainerId = trainerSelect.value;

        if (!start || !end) {
            alert('Please set the start and end time.');
            return;
        }

        if (end <= start) {
            alert('The end time must be after the start time.');
            return;
        }

        const date = getSelectedDateKey();
        const duration = getDuration(start, end);

        if (duration <= 0) {
            alert('Please enter a valid event duration.');
            return;
        }

        if (type === 'Class' && !classSelect.value) {
            alert('Please select a class.');
            classSelect.focus();
            return;
        }

        if (
            (type === 'Class' || type === 'Training') &&
            !trainerId
        ) {
            alert('Please choose a trainer.');
            trainerSelect.focus();
            return;
        }

        if (
            (type === 'Maintenance' || type === 'Holiday') &&
            !eventTitle.value.trim()
        ) {
            alert('Please enter an event title.');
            eventTitle.focus();
            return;
        }

        saveButton.disabled = true;
        saveButton.textContent = 'Saving...';

        try {
            const client = await window.GTG_SUPABASE_READY;

            if (type === 'Class' || type === 'Training') {
                const scheduleData = {
                    classesid: type === 'Class'
                        ? Number(classSelect.value)
                        : null,

                    trainerid: Number(trainerId),
                    scheduledate: date,
                    time: start,
                    duration_minutes: duration
                };

                const result = await client
                    .from('tbl_schedule')
                    .insert(scheduleData);

                if (result.error) throw result.error;

            } else {
                const userResult = await client.rpc(
                    'current_user_id'
                );

                if (userResult.error) throw userResult.error;

                const userId = Array.isArray(userResult.data)
                    ? userResult.data[0]
                    : userResult.data;

                const eventData = {
                    eventtype: type,
                    eventtitle: eventTitle.value.trim(),
                    eventdate: date,
                    starttime: start,
                    endtime: end,
                    trainerid: trainerId
                        ? Number(trainerId)
                        : null,
                    description: eventDescription.value.trim() || null,
                    createdby: userId || null
                };

                const result = await client
                    .from('tbl_calendar_event')
                    .insert(eventData);

                if (result.error) throw result.error;
            }

            alert('Event saved successfully!');

            eventTitle.value = '';
            eventDescription.value = '';
            startTime.value = '';
            endTime.value = '';
            classSelect.value = '';
            trainerSelect.value = '';

            await loadEvents(client);

        } catch (error) {
            showError(
                'Could not save the event: ' +
                (error.message || 'Unknown error')
            );
        } finally {
            saveButton.disabled = false;
            saveButton.textContent = 'Save Event';
        }
    }

    // DISPLAY EVENTS FOR SELECTED DATE
    function renderEventList() {
        eventList.innerHTML = '<h3>Events for Selected Day</h3>';

        if (!selectedDate) return;

        const date = getSelectedDateKey();

        const daySchedules = schedules.filter(function (item) {
            return item.scheduledate === date;
        });

        const dayOtherEvents = otherEvents.filter(function (item) {
            return item.eventdate === date;
        });

        if (!daySchedules.length && !dayOtherEvents.length) {
            const message = document.createElement('p');
            message.textContent = 'No events scheduled.';
            eventList.appendChild(message);
            return;
        }

        daySchedules.forEach(function (item) {
            const classItem = classes.find(function (c) {
                return String(c.classesid) === String(item.classesid);
            });

            const trainer = trainers.find(function (t) {
                return String(t.id) === String(item.trainerid);
            });

            const title = classItem
                ? classItem.classesname
                : 'Personal Training';

            const start = String(item.time || '').slice(0, 5);
            const end = addMinutes(start, item.duration_minutes);

            const card = document.createElement('div');
            card.className = 'event-card';

            const heading = document.createElement('strong');
            heading.textContent = title;
            card.appendChild(heading);

            const time = document.createElement('p');
            time.textContent =
                formatTime(start) + ' - ' + formatTime(end);
            card.appendChild(time);

            const trainerName = document.createElement('p');
            trainerName.textContent = getTrainerName(trainer);
            card.appendChild(trainerName);

            eventList.appendChild(card);
        });

        dayOtherEvents.forEach(function (item) {
            const trainer = trainers.find(function (t) {
                return String(t.id) === String(item.trainerid);
            });

            const card = document.createElement('div');
            card.className = 'event-card';

            const heading = document.createElement('strong');
            heading.textContent =
                item.eventtitle + ' (' + item.eventtype + ')';
            card.appendChild(heading);

            const time = document.createElement('p');
            time.textContent =
                formatTime(item.starttime) + ' - ' +
                formatTime(item.endtime);
            card.appendChild(time);

            if (trainer) {
                const trainerName = document.createElement('p');
                trainerName.textContent = trainer.name;
                card.appendChild(trainerName);
            }

            if (item.description) {
                const description = document.createElement('p');
                description.textContent = item.description;
                card.appendChild(description);
            }

            eventList.appendChild(card);
        });
    }

    // INITIALIZE
    async function init() {
        if (!window.GTG_SUPABASE_READY) {
            showError('Supabase client was not loaded.');
            return;
        }

        try {
            const client = await window.GTG_SUPABASE_READY;

            await loadTrainers(client);
            await loadClasses(client);
            await loadEvents(client);

            populateMonthSelect();

            monthSelect.addEventListener('change', function () {
                currentMonth = Number(monthSelect.value);
                renderCalendar();
            });

            eventType.addEventListener('change', updateFormFields);
            saveButton.addEventListener('click', saveEvent);

            updateFormFields();

            // Refresh data periodically.
            window.setInterval(async function () {
                try {
                    await loadEvents(client);
                } catch (error) {
                    console.error('Calendar refresh failed:', error);
                }
            }, 30000);

        } catch (error) {
            showError(
                'Could not load the Owner Calendar: ' +
                (error.message || 'Unknown error')
            );
        }
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();